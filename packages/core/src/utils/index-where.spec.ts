import { describe, expect, it } from 'vitest'
import type { CommonConfig, Index, Table } from '../types/schema'
import { combineWherePredicates, resolveIndexOverrideWhere, resolveIndexWhere } from './index-where'

const table: Table = {
  name: 'users',
  comment: '',
  fields: [
    { field_name: 'id', field_type: 'int', primary_key: true },
    { field_name: 'client_ref', field_type: 'varchar', field_length: 64 },
    { field_name: 'deleted_at', field_type: 'datetime' },
  ],
  indexes: [],
}

function makeIndex(patch: Partial<Index> = {}): Index {
  return { name: 'uk_ref', type: 'unique', columns: [{ name: 'client_ref' }], ...patch }
}

const common: CommonConfig = {
  default_config: {
    mysql: { database: {}, table: { mysql_engine: 'InnoDB', mysql_charset: 'utf8mb4', mysql_collation: 'utf8mb4_general_ci' } },
    postgresql: { quote_identifiers: true },
  },
  common_used_fields: {},
  logical_delete: { enabled: true, field: 'deleted_at' },
}

describe('combineWherePredicates', () => {
  it('drops empty parts and returns a single predicate verbatim', () => {
    expect(combineWherePredicates('', '  ', 'deleted_at IS NULL')).toBe('deleted_at IS NULL')
    expect(combineWherePredicates('', '')).toBe('')
  })

  it('parenthesizes every part when combining so OR precedence cannot leak', () => {
    expect(combineWherePredicates('status = \'a\' OR status = \'b\'', 'deleted_at IS NULL'))
      .toBe("(status = 'a' OR status = 'b') AND (deleted_at IS NULL)")
  })
})

describe('resolveIndexOverrideWhere', () => {
  it('reads the dialect-specific predicate and trims it', () => {
    const index = makeIndex({ postgresql: { where: '  client_ref IS NOT NULL ' }, sqlite: { where: 'client_ref <> \'\'' } })
    expect(resolveIndexOverrideWhere(index, 'postgresql')).toBe('client_ref IS NOT NULL')
    expect(resolveIndexOverrideWhere(index, 'sqlite')).toBe("client_ref <> ''")
  })

  it('is always empty for MySQL (no partial indexes)', () => {
    expect(resolveIndexOverrideWhere(makeIndex({ mysql: {} }), 'mysql')).toBe('')
  })
})

describe('resolveIndexWhere', () => {
  it('returns the explicit predicate when logical delete is not active', () => {
    const index = makeIndex({ postgresql: { where: 'client_ref IS NOT NULL' } })
    expect(resolveIndexWhere(index, table, 'postgresql', common)).toBe('client_ref IS NOT NULL')
  })

  it('keeps the logical-delete-only output bare', () => {
    const index = makeIndex({ active_only: true })
    expect(resolveIndexWhere(index, table, 'postgresql', common)).toBe('deleted_at IS NULL')
  })

  it('merges the explicit predicate and the logical-delete predicate with AND', () => {
    const index = makeIndex({ active_only: true, sqlite: { where: 'client_ref IS NOT NULL' } })
    expect(resolveIndexWhere(index, table, 'sqlite', common)).toBe('(client_ref IS NOT NULL) AND (deleted_at IS NULL)')
  })

  it('applies the logical-delete predicate to unique indexes only', () => {
    const index = makeIndex({ type: 'index', active_only: true, postgresql: { where: 'client_ref IS NOT NULL' } })
    expect(resolveIndexWhere(index, table, 'postgresql', common)).toBe('client_ref IS NOT NULL')
  })
})