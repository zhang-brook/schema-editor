import { themeRegistry } from './registry'
import { blueprintTheme } from './themes/blueprint'
import { classicDarkTheme } from './themes/classic-dark'
import { classicLightTheme } from './themes/classic-light'
import { instrumentTheme } from './themes/instrument'
import { paperTheme } from './themes/paper'

/**
 * Built-in theme packs. Registering a third-party theme is one call:
 * `registerTheme(myTheme)` from '@/theme' (after this module has been imported once).
 * Registration order is the order shown in the theme picker (after the "follow system" option).
 */
export const builtinThemes = [blueprintTheme, paperTheme, instrumentTheme, classicLightTheme, classicDarkTheme]

for (const theme of builtinThemes) themeRegistry.register(theme)

// Brand themes are the defaults: "follow system" resolves to blueprint (light) / instrument (dark).
// The legacy palettes stay registered as hidden themes so older stored preferences still resolve.
themeRegistry.setSystemThemes({ light: blueprintTheme.id, dark: instrumentTheme.id })

export {
  DEFAULT_THEME_PREFERENCE,
  SYSTEM_THEME_PREFERENCE,
  contrastRatio,
  createThemeRegistry,
  getTheme,
  listThemes,
  normalizePreference,
  parseColor,
  registerTheme,
  resolveThemeId,
  themeCssVars,
  themeRegistry,
  tokenCssVar,
  validateTheme,
} from './registry'
export type { SystemThemeDefaults, ThemePreference, ThemeRegistry } from './registry'
export { applyTheme, applyThemePreference, clearTheme } from './apply'
export { TOKEN_KEYS } from './types'
export type { ThemeAppearance, ThemeManifest, ThemeSwatch, ThemeTokens } from './types'