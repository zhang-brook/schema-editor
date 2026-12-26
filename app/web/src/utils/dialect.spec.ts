import { describe, expect, it } from 'vitest'
import { resolveDisplayDialect } from './dialect'

describe('resolveDisplayDialect', () => {
  it('keeps the configured dialect when it is enabled', () => {
    expect(resolveDisplayDialect(['mysql', 'postgresql', 'sqlite'], 'sqlite')).toBe('sqlite')
  })

  it('falls back to the first enabled dialect when unset or not enabled', () => {
    expect(resolveDisplayDialect(['postgresql', 'sqlite'])).toBe('postgresql')
    expect(resolveDisplayDialect(['postgresql', 'sqlite'], 'mysql')).toBe('postgresql')
  })

  it('falls back to mysql when no dialect is enabled', () => {
    expect(resolveDisplayDialect([], 'postgresql')).toBe('mysql')
  })
})
