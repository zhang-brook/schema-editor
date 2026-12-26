import { TOKEN_KEYS, type ThemeManifest } from './types'
import { getTheme, resolveThemeId, themeCssVars, tokenCssVar, type ThemePreference } from './registry'

/**
 * Applies a theme manifest to the root element: writes every token as an inline CSS variable,
 * sets `data-theme`, the `dark` class and `color-scheme`.
 */
export function applyTheme(theme: ThemeManifest, root: HTMLElement = document.documentElement): void {
  root.dataset.theme = theme.id
  root.classList.toggle('dark', theme.appearance === 'dark')
  root.style.colorScheme = theme.appearance
  const vars = themeCssVars(theme)
  for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value)
}

/** Removes every theme variable previously written by `applyTheme` */
export function clearTheme(root: HTMLElement = document.documentElement): void {
  for (const key of TOKEN_KEYS) root.style.removeProperty(tokenCssVar(key))
  delete root.dataset.theme
  root.classList.remove('dark')
  root.style.removeProperty('color-scheme')
}

/** Resolves the preference to a theme manifest and applies it; returns the applied theme */
export function applyThemePreference(
  preference: ThemePreference,
  prefersDark: boolean,
  root: HTMLElement = document.documentElement,
): ThemeManifest | undefined {
  const theme = getTheme(resolveThemeId(preference, prefersDark))
  if (theme !== undefined) applyTheme(theme, root)
  return theme
}