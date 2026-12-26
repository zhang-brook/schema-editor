import { describe, it, expect } from 'vitest'
import { applyTheme } from './apply'
import { DEFAULT_THEME_PREFERENCE, contrastRatio, createThemeRegistry, themeCssVars, tokenCssVar, validateTheme } from './registry'
import { TOKEN_KEYS, type ThemeManifest } from './types'
import { builtinThemes } from './index'

function makeTheme(overrides: Partial<ThemeManifest> = {}): ThemeManifest {
  const base = builtinThemes[0]!
  return {
    ...base,
    id: 'test-theme',
    name: 'Test',
    tokens: { ...base.tokens },
    ...overrides,
  }
}

/** Minimal DOM stand-in for applyTheme (unit tests run in the node environment) */
function fakeRoot() {
  const properties = new Map<string, string>()
  const classes = new Set<string>()
  return {
    dataset: {} as Record<string, string>,
    classList: {
      toggle: (name: string, force?: boolean) => {
        const next = force ?? !classes.has(name)
        if (next) classes.add(name)
        else classes.delete(name)
        return next
      },
      contains: (name: string) => classes.has(name),
    },
    style: {
      colorScheme: '',
      setProperty: (name: string, value: string) => properties.set(name, value),
      removeProperty: (name: string) => properties.delete(name),
      getPropertyValue: (name: string) => properties.get(name) ?? '',
    },
  }
}

describe('token names', () => {
  it('maps camelCase token keys to kebab-case CSS variables', () => {
    expect(tokenCssVar('surface2')).toBe('--surface-2')
    expect(tokenCssVar('accentSubtle2')).toBe('--accent-subtle-2')
    expect(tokenCssVar('fg')).toBe('--fg')
    expect(tokenCssVar('fontSizeBase')).toBe('--font-size-base')
    expect(tokenCssVar('radiusLg')).toBe('--radius-lg')
    expect(tokenCssVar('overlayBg')).toBe('--overlay-bg')
  })

  it('writes one CSS variable per token key', () => {
    const vars = themeCssVars(makeTheme())
    expect(Object.keys(vars)).toHaveLength(TOKEN_KEYS.length)
  })
})

describe('theme validation', () => {
  it('accepts every built-in theme', () => {
    for (const theme of builtinThemes) expect(validateTheme(theme)).toEqual([])
  })

  it('reports missing tokens and invalid ids', () => {
    const theme = makeTheme({ id: 'Bad_Id' })
    theme.tokens = { ...theme.tokens, accent: '' }
    const errors = validateTheme(theme)
    expect(errors.some(e => e.includes('id'))).toBe(true)
    expect(errors.some(e => e.includes('accent'))).toBe(true)
  })

  it('rejects themes with too little text contrast', () => {
    const theme = makeTheme()
    theme.tokens = { ...theme.tokens, surface: '#ffffff', fg: '#f0f0f0' }
    expect(validateTheme(theme).some(e => e.includes('contrast fg/surface'))).toBe(true)
  })

  it('computes WCAG contrast ratios', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 1)
    expect(contrastRatio('rgba(0, 0, 0, 0.5)', '#ffffff')).toBeNull()
  })
})

describe('theme registry', () => {
  it('rejects invalid and duplicate themes', () => {
    const registry = createThemeRegistry()
    expect(() => registry.register(makeTheme({ id: 'x', appearance: 'dim' as never }))).toThrow()
    registry.register(makeTheme())
    expect(() => registry.register(makeTheme())).toThrow(/already registered/)
    expect(registry.list().map(t => t.id)).toEqual(['test-theme'])
  })

  it('resolves system, explicit ids and legacy values against its own system defaults', () => {
    const registry = createThemeRegistry()
    registry.register(makeTheme({ id: 'day', appearance: 'light' }))
    registry.register(makeTheme({ id: 'night', appearance: 'dark' }))
    registry.setSystemThemes({ light: 'day', dark: 'night' })

    expect(registry.resolveThemeId('system', false)).toBe('day')
    expect(registry.resolveThemeId('system', true)).toBe('night')
    expect(registry.resolveThemeId('night', false)).toBe('night')
    expect(registry.normalizePreference('light')).toBe('day')
    expect(registry.normalizePreference('dark')).toBe('night')
    expect(registry.normalizePreference('classic-light')).toBe('day')
    expect(registry.normalizePreference('missing')).toBe(DEFAULT_THEME_PREFERENCE)
  })
})

describe('applyTheme', () => {
  it('writes CSS variables and toggles the dark class', () => {
    const root = fakeRoot()
    const instrument = builtinThemes.find(t => t.id === 'instrument')!
    applyTheme(instrument, root as unknown as HTMLElement)

    expect(root.dataset.theme).toBe('instrument')
    expect(root.classList.contains('dark')).toBe(true)
    expect(root.style.colorScheme).toBe('dark')
    expect(root.style.getPropertyValue('--accent')).toBe(instrument.tokens.accent)
    expect(root.style.getPropertyValue('--surface-2')).toBe(instrument.tokens.surface2)

    const blueprint = builtinThemes.find(t => t.id === 'blueprint')!
    applyTheme(blueprint, root as unknown as HTMLElement)
    expect(root.classList.contains('dark')).toBe(false)
    expect(root.style.getPropertyValue('--accent')).toBe(blueprint.tokens.accent)
  })
})