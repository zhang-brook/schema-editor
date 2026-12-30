import { describe, expect, it } from 'vitest'
import { highlightSegments } from './search-highlight'

describe('highlightSegments', () => {
  it('returns the whole text unmatched when the query is empty', () => {
    expect(highlightSegments('users', '  ')).toEqual([{ text: 'users', match: false }])
    expect(highlightSegments('', 'users')).toEqual([])
  })

  it('marks every case-insensitive occurrence', () => {
    expect(highlightSegments('User_Users', 'user')).toEqual([
      { text: 'User', match: true },
      { text: '_', match: false },
      { text: 'User', match: true },
      { text: 's', match: false },
    ])
  })

  it('matches multiple terms and merges overlapping ranges', () => {
    expect(highlightSegments('foobar', 'foo oob')).toEqual([
      { text: 'foob', match: true },
      { text: 'ar', match: false },
    ])
    expect(highlightSegments('abcdef', 'abc cde')).toEqual([
      { text: 'abcde', match: true },
      { text: 'f', match: false },
    ])
    expect(highlightSegments('a.b value', 'a.b')).toEqual([
      { text: 'a.b', match: true },
      { text: ' value', match: false },
    ])
  })

  it('keeps a single unmatched segment when nothing matches', () => {
    expect(highlightSegments('orders', 'xyz')).toEqual([{ text: 'orders', match: false }])
  })
})