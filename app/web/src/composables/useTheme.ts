import { ref } from 'vue'
import { themeRegistry } from '@/theme'
import { applyThemePreference } from '@/theme/apply'
import type { ThemePreference } from '@/theme'

/** Theme preference: `system` follows the OS light/dark mode, any other value is a registered theme id */
export type { ThemePreference }
export type ResolvedTheme = 'light' | 'dark'

const THEME_PREF = 'schema-editor.theme'
/** Appearance of the last applied theme; read by the prepaint script in index.html for themes other than system/light/dark */
const THEME_APPEARANCE_CACHE = 'schema-editor.theme-appearance'

/** Invalid and retired preferences fall back to the default; legacy `light`/`dark` map to the current system defaults */
export function normalizePreference(value: unknown): ThemePreference {
  return themeRegistry.normalizePreference(value)
}

/** Appearance a preference resolves to (drives `html.dark`, color-scheme and the window chrome) */
export function resolveTheme(preference: ThemePreference, prefersDark: boolean): ResolvedTheme {
  return themeRegistry.resolveAppearance(preference, prefersDark)
}

const darkQuery = typeof window === 'undefined' ? null : window.matchMedia('(prefers-color-scheme: dark)')

function readPreference(): ThemePreference {
  if (typeof localStorage === 'undefined') return normalizePreference(undefined)
  return normalizePreference(localStorage.getItem(THEME_PREF))
}

const preference = ref<ThemePreference>(readPreference())
const resolved = ref<ResolvedTheme>(resolveTheme(preference.value, darkQuery?.matches ?? false))

function apply() {
  const prefersDark = darkQuery?.matches ?? false
  const theme = applyThemePreference(preference.value, prefersDark)
  const appearance: ResolvedTheme = theme?.appearance ?? (prefersDark ? 'dark' : 'light')
  resolved.value = appearance
  if (typeof localStorage !== 'undefined') localStorage.setItem(THEME_APPEARANCE_CACHE, appearance)
}

export function setTheme(next: ThemePreference) {
  preference.value = normalizePreference(next)
  if (typeof localStorage !== 'undefined') localStorage.setItem(THEME_PREF, preference.value)
  apply()
}

/** Applies the theme and follows system light/dark changes (called once at app startup) */
export function initTheme() {
  apply()
  darkQuery?.addEventListener('change', () => {
    if (preference.value === 'system') apply()
  })
}

export function useTheme() {
  return { preference, resolved, setTheme }
}