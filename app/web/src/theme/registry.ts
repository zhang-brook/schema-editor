import { TOKEN_KEYS, type ThemeAppearance, type ThemeManifest, type ThemeTokens } from './types'

/** Theme preference: `system` follows the OS light/dark mode, any other value is a registered theme id */
export type ThemePreference = string

/** Default preference before any theme has been chosen (`blueprint` once the brand themes are the default) */
export const DEFAULT_THEME_PREFERENCE: ThemePreference = 'system'

export const SYSTEM_THEME_PREFERENCE = 'system'

/** Legacy storage values (pre theme-picker builds) mapped to their theme ids through the system defaults */
const LEGACY_PREFERENCES = new Set(['light', 'dark'])

/** Theme ids that were shipped temporarily and map to the current system light / dark defaults */
const OBSOLETE_THEME_ALIASES: Record<string, 'light' | 'dark'> = {
  'classic-light': 'light',
  'classic-dark': 'dark',
}

const THEME_ID_PATTERN = /^[a-z][a-z0-9-]*$/

/** Minimum contrast ratios checked for third-party themes (WCAG AA: 4.5 for body text, 3 for secondary text and filled buttons) */
const CONTRAST_RULES: readonly { fg: keyof ThemeTokens; bg: keyof ThemeTokens; min: number }[] = [
  { fg: 'fg', bg: 'surface', min: 4.5 },
  { fg: 'fgMuted', bg: 'surface', min: 3 },
  { fg: 'accentFg', bg: 'accent', min: 3 },
]

interface Rgb {
  r: number
  g: number
  b: number
}

export function tokenCssVar(key: keyof ThemeTokens): string {
  return `--${key
    .replace(/([a-zA-Z])(\d)/g, '$1-$2')
    .replace(/([a-z])([A-Z])/g, '$1-$2')
    .toLowerCase()}`
}

export function themeCssVars(theme: ThemeManifest): Record<string, string> {
  const vars: Record<string, string> = {}
  for (const key of TOKEN_KEYS) vars[tokenCssVar(key)] = theme.tokens[key]
  return vars
}

/** Parses #rgb / #rrggbb / rgb() colors; colors with alpha return null (not evaluated for contrast) */
export function parseColor(value: string): Rgb | null {
  const text = value.trim()
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text)
  if (hex !== null) {
    const raw = hex[1]!
    const full = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw
    return {
      r: parseInt(full.slice(0, 2), 16),
      g: parseInt(full.slice(2, 4), 16),
      b: parseInt(full.slice(4, 6), 16),
    }
  }
  const fn = /^rgb\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)\s*\)$/i.exec(text)
  if (fn !== null) return { r: Number(fn[1]), g: Number(fn[2]), b: Number(fn[3]) }
  return null
}

function luminance({ r, g, b }: Rgb): number {
  const channel = (value: number) => {
    const s = value / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

/** Contrast ratio between two colors; null when either color cannot be evaluated (e.g. rgba) */
export function contrastRatio(a: string, b: string): number | null {
  const ca = parseColor(a)
  const cb = parseColor(b)
  if (ca === null || cb === null) return null
  const la = luminance(ca)
  const lb = luminance(cb)
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la]
  return (hi + 0.05) / (lo + 0.05)
}

/** Returns a list of validation errors; an empty list means the manifest can be registered */
export function validateTheme(manifest: unknown): string[] {
  const errors: string[] = []
  if (manifest === null || typeof manifest !== 'object') return ['theme manifest must be an object']
  const theme = manifest as Partial<ThemeManifest>

  if (typeof theme.id !== 'string' || !THEME_ID_PATTERN.test(theme.id)) {
    errors.push('id must match /^[a-z][a-z0-9-]*$/')
  }
  if (typeof theme.name !== 'string' || theme.name.trim() === '') errors.push('name is required')
  if (typeof theme.description !== 'string') errors.push('description must be a string')
  if (theme.appearance !== 'light' && theme.appearance !== 'dark') errors.push('appearance must be "light" or "dark"')
  if (theme.swatch === null || typeof theme.swatch !== 'object') {
    errors.push('swatch is required')
  } else {
    for (const key of ['bg', 'accent', 'live'] as const) {
      if (typeof theme.swatch[key] !== 'string' || theme.swatch[key]!.trim() === '') errors.push(`swatch.${key} is required`)
    }
  }

  const tokens = theme.tokens as Partial<ThemeTokens> | undefined
  if (tokens === null || typeof tokens !== 'object') {
    errors.push('tokens are required')
    return errors
  }
  const missing: string[] = []
  for (const key of TOKEN_KEYS) {
    const value = tokens[key]
    if (typeof value !== 'string' || value.trim() === '') missing.push(key)
  }
  if (missing.length > 0) errors.push(`missing tokens: ${missing.join(', ')}`)
  if (missing.length > 0) return errors

  for (const rule of CONTRAST_RULES) {
    const ratio = contrastRatio(tokens[rule.fg]!, tokens[rule.bg]!)
    if (ratio !== null && ratio < rule.min) {
      errors.push(`contrast ${rule.fg}/${rule.bg} is ${ratio.toFixed(2)}, expected >= ${rule.min}`)
    }
  }
  return errors
}

export interface SystemThemeDefaults {
  light: string
  dark: string
}

export interface ThemeRegistry {
  register(manifest: ThemeManifest): void
  list(): ThemeManifest[]
  get(id: string): ThemeManifest | undefined
  has(id: string): boolean
  setSystemThemes(defaults: Partial<SystemThemeDefaults>): void
  getSystemThemes(): SystemThemeDefaults
  /** Maps a stored preference (including legacy and retired values) to a valid preference */
  normalizePreference(value: unknown): ThemePreference
  /** Resolves a preference to a registered theme id */
  resolveThemeId(preference: ThemePreference, prefersDark: boolean): string
  resolveAppearance(preference: ThemePreference, prefersDark: boolean): ThemeAppearance
}

interface RegistryState {
  themes: Map<string, ThemeManifest>
  order: string[]
  system: SystemThemeDefaults
}

export function createThemeRegistry(): ThemeRegistry {
  const state: RegistryState = {
    themes: new Map(),
    order: [],
    system: { light: '', dark: '' },
  }

  function register(manifest: ThemeManifest): void {
    const errors = validateTheme(manifest)
    if (errors.length > 0) throw new Error(`Invalid theme "${String((manifest as { id?: unknown })?.id)}": ${errors.join('; ')}`)
    if (state.themes.has(manifest.id)) throw new Error(`Theme "${manifest.id}" is already registered`)
    state.themes.set(manifest.id, manifest)
    state.order.push(manifest.id)
  }

  function get(id: string): ThemeManifest | undefined {
    return state.themes.get(id)
  }

  function systemThemeId(kind: 'light' | 'dark'): string {
    const configured = state.system[kind]
    if (configured !== '' && state.themes.has(configured)) return configured
    const first = state.order.find((id) => state.themes.get(id)?.appearance === kind)
    return first ?? state.order[0] ?? ''
  }

  function setSystemThemes(defaults: Partial<SystemThemeDefaults>): void {
    if (defaults.light !== undefined) state.system.light = defaults.light
    if (defaults.dark !== undefined) state.system.dark = defaults.dark
  }

  function normalizePreference(value: unknown): ThemePreference {
    if (typeof value !== 'string' || value === '') return DEFAULT_THEME_PREFERENCE
    if (value === SYSTEM_THEME_PREFERENCE) return SYSTEM_THEME_PREFERENCE
    const alias = OBSOLETE_THEME_ALIASES[value]
    if (alias !== undefined) return systemThemeId(alias) || DEFAULT_THEME_PREFERENCE
    if (value === 'light' || value === 'dark') return systemThemeId(value)
    if (state.themes.has(value)) return value
    return DEFAULT_THEME_PREFERENCE
  }

  function resolveThemeId(preference: ThemePreference, prefersDark: boolean): string {
    const normalized = normalizePreference(preference)
    if (normalized !== SYSTEM_THEME_PREFERENCE) return normalized
    return systemThemeId(prefersDark ? 'dark' : 'light')
  }

  function resolveAppearance(preference: ThemePreference, prefersDark: boolean): ThemeAppearance {
    const theme = state.themes.get(resolveThemeId(preference, prefersDark))
    if (theme !== undefined) return theme.appearance
    return prefersDark ? 'dark' : 'light'
  }

  return {
    register,
    list: () => state.order.map((id) => state.themes.get(id)!),
    get,
    has: (id) => state.themes.has(id),
    setSystemThemes,
    getSystemThemes: () => ({ ...state.system }),
    normalizePreference,
    resolveThemeId,
    resolveAppearance,
  }
}

/** Registry shared by the app; built-in themes are registered in theme/index.ts */
export const themeRegistry = createThemeRegistry()

export function listThemes(): ThemeManifest[] {
  return themeRegistry.list()
}

export function getTheme(id: string): ThemeManifest | undefined {
  return themeRegistry.get(id)
}

export function registerTheme(manifest: ThemeManifest): void {
  themeRegistry.register(manifest)
}

export function normalizePreference(value: unknown): ThemePreference {
  return themeRegistry.normalizePreference(value)
}

export function resolveThemeId(preference: ThemePreference, prefersDark: boolean): string {
  return themeRegistry.resolveThemeId(preference, prefersDark)
}

export function isLegacyPreference(value: unknown): boolean {
  return typeof value === 'string' && LEGACY_PREFERENCES.has(value)
}