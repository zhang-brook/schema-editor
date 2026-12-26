import { describe, expect, it } from 'vitest'
import { parseCreateTableStatements, type ParsedTable } from '../../utils/sql-parser'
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
})