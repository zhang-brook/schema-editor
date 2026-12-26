/**
 * SQL syntax highlighting for the preview dock: a single-pass scanner that only classifies
 * comments, string literals, numbers and words (keyword / type / plain).
 * It is not a parser — anything unrecognised stays plain text, so the output is always the exact input.
 */

export type SqlTokenKind = 'plain' | 'keyword' | 'type' | 'string' | 'number' | 'comment'

export interface SqlToken {
  kind: SqlTokenKind
  text: string
}

const KEYWORDS = new Set([
  'CREATE', 'ALTER', 'DROP', 'TRUNCATE', 'TABLE', 'VIEW', 'INDEX', 'UNIQUE', 'PRIMARY', 'KEY', 'FOREIGN',
  'REFERENCES', 'CONSTRAINT', 'CHECK', 'DEFAULT', 'NULL', 'NOT', 'EXISTS', 'IF', 'ADD', 'COLUMN', 'MODIFY',
  'CHANGE', 'RENAME', 'OWNER', 'TO', 'CASCADE', 'RESTRICT', 'ON', 'DELETE', 'UPDATE', 'SET', 'USING', 'WHERE',
  'AND', 'OR', 'IN', 'IS', 'LIKE', 'BETWEEN', 'ASC', 'DESC', 'NULLS', 'FIRST', 'LAST', 'COMMENT', 'ENGINE',
  'CHARSET', 'CHARACTER', 'COLLATE', 'AUTO_INCREMENT', 'UNSIGNED', 'ZEROFILL', 'ROW_FORMAT', 'WITHOUT', 'ROWID',
  'TEMPORARY', 'TEMP', 'CONCURRENTLY', 'INCLUDE', 'PARTITION', 'RANGE', 'LIST', 'HASH', 'BY', 'VALUES',
  'INSERT', 'INTO', 'SELECT', 'FROM', 'ORDER', 'GROUP', 'HAVING', 'LIMIT', 'OFFSET', 'AS', 'DISTINCT', 'JOIN',
  'LEFT', 'RIGHT', 'INNER', 'OUTER', 'FULL', 'CROSS', 'UNION', 'ALL', 'WITH', 'GENERATED', 'ALWAYS', 'STORED',
  'VIRTUAL', 'IDENTITY', 'SEQUENCE', 'PRAGMA', 'TRUE', 'FALSE', 'CURRENT_TIMESTAMP', 'CURRENT_DATE',
  'CURRENT_TIME', 'CAST', 'INTERVAL', 'EXPLAIN', 'ANALYZE', 'VACUUM', 'GRANT', 'REVOKE', 'TRIGGER',
  'FUNCTION', 'PROCEDURE', 'BEGIN', 'END', 'COMMIT', 'ROLLBACK', 'CASE', 'WHEN', 'THEN', 'ELSE',
])

const TYPES = new Set([
  'INT', 'INTEGER', 'BIGINT', 'SMALLINT', 'TINYINT', 'MEDIUMINT', 'SERIAL', 'BIGSERIAL', 'SMALLSERIAL',
  'DECIMAL', 'NUMERIC', 'FLOAT', 'DOUBLE', 'REAL', 'PRECISION', 'CHAR', 'VARCHAR', 'NVARCHAR', 'NCHAR',
  'TEXT', 'TINYTEXT', 'MEDIUMTEXT', 'LONGTEXT', 'BLOB', 'TINYBLOB', 'MEDIUMBLOB', 'LONGBLOB', 'BYTEA',
  'BOOLEAN', 'BOOL', 'DATE', 'DATETIME', 'TIMESTAMP', 'TIMESTAMPTZ', 'TIME', 'TIMETZ', 'YEAR', 'JSON', 'JSONB',
  'UUID', 'ENUM', 'BIT', 'VARBIT', 'MONEY', 'INET', 'CIDR', 'MACADDR', 'XML', 'ARRAY', 'VECTOR', 'GEOMETRY',
  'POINT', 'LINESTRING', 'POLYGON',
])

/** comments | single-quoted strings ('' and backslash escapes) | numbers | words; the gaps between matches stay plain */
const SCAN = /(--[^\n]*|\/\*[\s\S]*?\*\/)|('(?:''|\\.|[^'\\])*')|(\b\d+(?:\.\d+)?\b)|([A-Za-z_][A-Za-z0-9_$]*)/g

export function tokenizeSql(sql: string): SqlToken[] {
  const tokens: SqlToken[] = []
  const push = (kind: SqlTokenKind, text: string) => {
    if (text === '') return
    const last = tokens[tokens.length - 1]
    if (last !== undefined && last.kind === kind) last.text += text
    else tokens.push({ kind, text })
  }

  let cursor = 0
  SCAN.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = SCAN.exec(sql)) !== null) {
    if (match.index > cursor) push('plain', sql.slice(cursor, match.index))
    const text = match[0]
    if (match[1] !== undefined) push('comment', text)
    else if (match[2] !== undefined) push('string', text)
    else if (match[3] !== undefined) push('number', text)
    else if (TYPES.has(text)) push('type', text)
    else if (KEYWORDS.has(text)) push('keyword', text)
    else push('plain', text)
    cursor = match.index + text.length
  }
  if (cursor < sql.length) push('plain', sql.slice(cursor))
  return tokens
}