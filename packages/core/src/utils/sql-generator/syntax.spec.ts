import { describe, expect, it } from 'vitest'
import type { CommonConfig, Index } from '../../types/schema'
import { mysqlSyntax } from './mysql'
import { postgresqlSyntax } from './postgresql'
import { sqliteSyntax } from './sqlite'
import { DIALECT_SYNTAX } from './index'
import { ALL_SQL_DIALECTS } from './shared'

const commonConfig: CommonConfig = {
  default_config: {
    mysql: { database: {}, table: { mysql_engine: '', mysql_charset: '', mysql_collation: '' } },
    postgresql: { quote_identifiers: true },
    sqlite: { quote_identifiers: true },
  },
  common_used_fields: {},
}

const noQuoteConfig: CommonConfig = {
  ...commonConfig,
  default_config: {
    ...commonConfig.default_config,
    postgresql: { quote_identifiers: false },
    sqlite: { quote_identifiers: false },
  },
}

describe('DIALECT_SYNTAX registry', () => {
  it('registers one implementation per dialect', () => {
    expect(Object.keys(DIALECT_SYNTAX).sort()).toEqual([...ALL_SQL_DIALECTS].sort())
    expect(DIALECT_SYNTAX.mysql).toBe(mysqlSyntax)
    expect(DIALECT_SYNTAX.postgresql).toBe(postgresqlSyntax)
    expect(DIALECT_SYNTAX.sqlite).toBe(sqliteSyntax)
  })
})

describe('quoteIdent', () => {
  it('mysql quotes with backticks', () => {
    expect(mysqlSyntax.quoteIdent('users', commonConfig)).toBe('`users`')
    expect(mysqlSyntax.quoteIdent('users', null)).toBe('`users`')
  })

  it('postgresql / sqlite quote with double quotes', () => {
    expect(postgresqlSyntax.quoteIdent('users', commonConfig)).toBe('"users"')
    expect(sqliteSyntax.quoteIdent('users', commonConfig)).toBe('"users"')
  })

  it('postgresql / sqlite leave identifiers unquoted when quote_identifiers=false', () => {
    expect(postgresqlSyntax.quoteIdent('users', noQuoteConfig)).toBe('users')
    expect(sqliteSyntax.quoteIdent('users', noQuoteConfig)).toBe('users')
  })

  it('every dialect escapes an embedded quote character consistently while quoting', () => {
    expect(mysqlSyntax.quoteIdent('a`b', commonConfig)).toBe('`a``b`')
    expect(postgresqlSyntax.quoteIdent('a"b', commonConfig)).toBe('"a""b"')
    expect(sqliteSyntax.quoteIdent('a"b', commonConfig)).toBe('"a""b"')
  })

  it('unquoted identifiers stay raw (nothing to escape when quoting is disabled)', () => {
    expect(postgresqlSyntax.quoteIdent('a"b', noQuoteConfig)).toBe('a"b')
    expect(sqliteSyntax.quoteIdent('a"b', noQuoteConfig)).toBe('a"b')
  })
})

describe('stringLiteral', () => {
  it('mysql escapes backslashes, single quotes and newlines', () => {
    expect(mysqlSyntax.stringLiteral('plain')).toBe("'plain'")
    expect(mysqlSyntax.stringLiteral("O'Neil")).toBe("'O''Neil'")
    expect(mysqlSyntax.stringLiteral('C:\\new')).toBe("'C:\\\\new'")
    expect(mysqlSyntax.stringLiteral('a\nb')).toBe("'a\\nb'")
  })

  it('postgresql only doubles single quotes and keeps newlines / backslashes as-is', () => {
    expect(postgresqlSyntax.stringLiteral("O'Neil")).toBe("'O''Neil'")
    expect(postgresqlSyntax.stringLiteral('C:\\new')).toBe("'C:\\new'")
    expect(postgresqlSyntax.stringLiteral('a\nb')).toBe("'a\nb'")
  })

  it('sqlite only doubles single quotes', () => {
    expect(sqliteSyntax.stringLiteral("O'Neil")).toBe("'O''Neil'")
    expect(sqliteSyntax.stringLiteral('C:\\new')).toBe("'C:\\new'")
    expect(sqliteSyntax.stringLiteral('a\nb')).toBe("'a\nb'")
  })
})

describe('resolveIndexName', () => {
  const index = (extra: Partial<Index> = {}): Index => ({ type: 'index', name: 'idx_a', columns: [{ name: 'id' }], ...extra })

  it('mysql expands {pre}/{post} and keeps a missing name undefined', () => {
    expect(mysqlSyntax.resolveIndexName(index({ name: '{pre}email' }), 't')).toBe('idx_email')
    expect(mysqlSyntax.resolveIndexName(index({ name: undefined }), 't')).toBeUndefined()
    expect(mysqlSyntax.resolveIndexName(index({ name: '{pre}{post}' }), 't')).toBeUndefined()
  })

  it('sqlite falls back to prefix + column names', () => {
    expect(sqliteSyntax.resolveIndexName(index({ name: undefined }), 't')).toBe('idx_id')
    expect(sqliteSyntax.resolveIndexName(index({ name: '{pre}{post}' }), 't')).toBe('idx_id')
  })

  it('postgresql includes the table name in the prefix and falls back to columns', () => {
    expect(postgresqlSyntax.resolveIndexName(index({ type: 'unique', name: '{pre}email' }), 'users')).toBe('uk__users__email')
    expect(postgresqlSyntax.resolveIndexName(index({ name: undefined, columns: [{ name: 'a' }, { name: 'b' }] }), 'users')).toBe('idx__users__a_b')
  })
})