import { describe, it, expect } from 'vitest'
import { normalizePreference, resolveTheme } from './useTheme'
import { DEFAULT_THEME_PREFERENCE, themeRegistry } from '@/theme'

describe('theme preference', () => {
  const systemDefaults = themeRegistry.getSystemThemes()

  it('system follows the system light/dark mode', () => {
    expect(resolveTheme('system', true)).toBe('dark')
    expect(resolveTheme('system', false)).toBe('light')
  })

  it('a theme id is fixed and unaffected by the system', () => {
    expect(resolveTheme('blueprint', true)).toBe('light')
    expect(resolveTheme('paper', true)).toBe('light')
    expect(resolveTheme('instrument', false)).toBe('dark')
  })

  it('legacy light / dark map to the current system default themes', () => {
    expect(normalizePreference('light')).toBe(systemDefaults.light)
    expect(normalizePreference('dark')).toBe(systemDefaults.dark)
    expect(resolveTheme('light', true)).toBe('light')
    expect(resolveTheme('dark', false)).toBe('dark')
  })

  it('invalid preference values fall back to the default', () => {
    expect(normalizePreference('sepia')).toBe(DEFAULT_THEME_PREFERENCE)
    expect(normalizePreference(undefined)).toBe(DEFAULT_THEME_PREFERENCE)
    expect(normalizePreference(null)).toBe(DEFAULT_THEME_PREFERENCE)
    expect(normalizePreference('dark')).toBe(systemDefaults.dark)
    expect(normalizePreference('instrument')).toBe('instrument')
  })
})