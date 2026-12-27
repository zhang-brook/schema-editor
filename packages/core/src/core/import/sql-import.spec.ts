import { describe, expect, it } from 'vitest'
import type { CommonConfig } from '../../types/schema'
import { parseCreateTableStatements, type ParsedTable } from '../../utils/sql-parser'
import { generateTablePostgreSQL } from '../../utils/sql-generator/postgresql'
import { DEFAULT_UNIFIED_TYPES } from '../../utils/unified-types'
import { diskName } from '../workspace/layout'
import { buildImportedTables, parsedTableToTable, uniqueImportName } from './sql-import'

const parse = (sql: string) => parseCreateTableStatements(sql).tables
const emptyParsed: ParsedTable = { name: 'empty', ifNotExists: false, temporary: false, columns: [], constraints: [], options: {} }

describe('SQL import helpers', () => {
  it('converts parsed constraints into table fields and indexes', () => {
    const [parsed] = parse("CREATE TABLE `users` (`id` BIGINT NOT NULL AUTO_INCREMENT, `name` VARCHAR(40) UNIQUE, PRIMARY KEY (`id`), UNIQUE KEY `uk_name` (`name`)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='users';")
    const table = parsedTableToTable(parsed!, 'mysql', DEFAULT_UNIFIED_TYPES)
    expect(table.name).toBe('users')
    expect(table.comment).toBe('users')
    expect(table.fields.map(field => field.field_name)).toEqual(['id', 'name'])
    expect(table.fields[0]).toMatchObject({ primary_key: true, not_null: true })
    expect(table.indexes.map(index => [index.type, index.name])).toEqual([['unique', 'uk_name']])
    expect(table.mysql).toEqual({ mysql_engine: 'InnoDB', mysql_charset: 'utf8mb4' })
  })

  it('builds imported tables using original parse indexes for name edits and drops empty statements', () => {
    const parsed = parse('; CREATE TABLE first (id INT PRIMARY KEY); CREATE TABLE second (name VARCHAR(10));')
    const tables = buildImportedTables([emptyParsed, ...parsed], { 2: ' renamed ' }, 'postgresql', DEFAULT_UNIFIED_TYPES)
    expect(tables.map(table => table.name)).toEqual(['first', 'renamed'])
  })

  it('generates collision-free import names based on on-disk identity', () => {
    const used = new Set<string>([diskName('Users'), 'schema.json'])
    expect(uniqueImportName('users', used, 'table')).toBe('users_1')
    expect(uniqueImportName('schema.json', used, 'table')).toBe('schema.json_1')
    expect(uniqueImportName('CON', used, 'fallback')).toBe('fallback')
    expect(used.has(diskName('fallback'))).toBe(true)
  })

  it('imports PostgreSQL cast defaults and timestamp with time zone and regenerates them verbatim', () => {
    const sql = `
      CREATE TABLE "account"."oidc_client" (
        "id" bigint NOT NULL,
        "client_name" varchar(128) NOT NULL DEFAULT '',
        "redirect_uris" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "token_endpoint_auth_method" varchar(32) NOT NULL DEFAULT 'none',
        "require_pkce" boolean NOT NULL DEFAULT TRUE,
        "create_at" timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "pk_oidc_client" PRIMARY KEY ("id")
      );
    `
    const result = parseCreateTableStatements(sql)
    expect(result.messages).toEqual([])
    const table = parsedTableToTable(result.tables[0]!, 'postgresql', DEFAULT_UNIFIED_TYPES)

    expect(table.fields.find(f => f.field_name === 'redirect_uris')).toMatchObject({
      unified_type: 'JSON', not_null: true, default: '[]', quote_default: true,
    })
    expect(table.fields.find(f => f.field_name === 'create_at')).toMatchObject({
      unified_type: 'RecommendDateTime', default: 'CURRENT_TIMESTAMP',
    })

    const commonConfig: CommonConfig = {
      default_config: {
      table_ddl_mode: 'create',
      mysql: {
        database: {},
        table: { mysql_engine: 'InnoDB', mysql_charset: 'utf8mb4', mysql_collation: 'utf8mb4_general_ci' },
      },
      postgresql: { quote_identifiers: true },
    },
      common_used_fields: {},
      unified_types: DEFAULT_UNIFIED_TYPES,
    }
    const ddl = generateTablePostgreSQL(table, 'account', commonConfig)
    expect(ddl).toContain(`"client_name" VARCHAR(128) NOT NULL DEFAULT ''`)
    expect(ddl).toContain(`"redirect_uris" JSONB NOT NULL DEFAULT '[]'`)
    expect(ddl).toContain(`"token_endpoint_auth_method" VARCHAR(32) NOT NULL DEFAULT 'none'`)
    expect(ddl).toContain(`"require_pkce" BOOLEAN NOT NULL DEFAULT TRUE`)
    expect(ddl).toContain(`"create_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP`)
    expect(parseCreateTableStatements(ddl).messages).toEqual([])
  })

  it('applies per-column unified type overrides, including opting out to keep the raw SQL type', () => {
    const parsed = parseCreateTableStatements('CREATE TABLE t (a timestamp(3) with time zone, b timestamp(3) with time zone, c timestamp(3) with time zone);').tables[0]!
    const table = parsedTableToTable(parsed, 'postgresql', DEFAULT_UNIFIED_TYPES, ['Timestamp', null, undefined])
    expect(table.fields[0]).toMatchObject({ unified_type: 'Timestamp', field_length: 3 })
    expect(table.fields[1]).toMatchObject({ field_type: 'TIMESTAMP WITH TIME ZONE', field_length: 3 })
    expect(table.fields[1]!.unified_type).toBeUndefined()
    expect(table.fields[2]).toMatchObject({ unified_type: 'RecommendDateTime' })

    const empty: ParsedTable = { name: 'empty', ifNotExists: false, temporary: false, columns: [], constraints: [], options: {} }
    const imported = buildImportedTables([empty, parsed], {}, 'postgresql', DEFAULT_UNIFIED_TYPES, { '1:0': null })
    expect(imported[0]!.fields[0]!.unified_type).toBeUndefined()
    expect(imported[0]!.fields[0]!.field_type).toBe('TIMESTAMP WITH TIME ZONE')
    expect(imported[0]!.fields[1]!.unified_type).toBe('RecommendDateTime')
  })
})