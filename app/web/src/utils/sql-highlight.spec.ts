import { describe, it, expect } from 'vitest'
import { tokenizeSql, type SqlToken } from './sql-highlight'

/** Helper: non-plain tokens as `kind:text` list */
function marked(sql: string): string[] {
  return tokenizeSql(sql)
    .filter((token) => token.kind !== 'plain')
    .map((token) => `${token.kind}:${token.text}`)
}

function roundTrip(sql: string): string {
  return tokenizeSql(sql).map((token: SqlToken) => token.text).join('')
}

describe('tokenizeSql', () => {
  it('always reproduces the exact input text', () => {
    const sql = [
      '-- header',
      'CREATE TABLE `orders` (',
      '  `id` BIGINT NOT NULL AUTO_INCREMENT,',
      "  `note` VARCHAR(255) DEFAULT 'it''s -- not a comment',",
      '  PRIMARY KEY (`id`)',
      ') ENGINE = InnoDB; /* tail */',
    ].join('\n')
    expect(roundTrip(sql)).toBe(sql)
  })

  it('classifies keywords, types, strings, numbers and comments', () => {
    expect(marked("COMMENT 'a''b' ON 42")).toEqual([
      'keyword:COMMENT',
      "string:'a''b'",
      'keyword:ON',
      'number:42',
    ])
    expect(marked('-- note\nVARCHAR(32)')).toEqual([
      'comment:-- note',
      'type:VARCHAR',
      'number:32',
    ])
    expect(marked('/* block */')).toEqual(['comment:/* block */'])
  })

  it('leaves quoted identifiers and lowercase words plain', () => {
    expect(marked('`text` "date" varchar col_1')).toEqual([])
  })

  it('does not treat dashes or comment markers inside strings as comments', () => {
    expect(marked("DEFAULT '-- x /* y */'")).toEqual([
      'keyword:DEFAULT',
      "string:'-- x /* y */'",
    ])
  })

  it('merges adjacent tokens of the same kind', () => {
    expect(tokenizeSql('CREATE  TABLE')).toEqual([
      { kind: 'keyword', text: 'CREATE' },
      { kind: 'plain', text: '  ' },
      { kind: 'keyword', text: 'TABLE' },
    ])
  })

  it('handles empty input', () => {
    expect(tokenizeSql('')).toEqual([])
  })
})