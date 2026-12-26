/** Appearance of a theme: drives the `color-scheme`, the `html.dark` class and the window chrome */
export type ThemeAppearance = 'light' | 'dark'

/** Three representative colors shown in the theme picker */
export interface ThemeSwatch {
  bg: string
  accent: string
  live: string
}

/**
 * Semantic design tokens a theme must provide.
 * Keys are camelCase; they are written to CSS custom properties as kebab-case
 * (e.g. `surface2` -> `--surface-2`, `accentSubtle2` -> `--accent-subtle-2`).
 * Component styles must only read these variables (plus the constants in assets/style/tokens.css).
 */
export interface ThemeTokens {
  // Surfaces
  canvas: string
  surface: string
  surface2: string
  surface3: string
  overlayBg: string

  // Borders
  border: string
  borderMuted: string
  borderStrong: string

  // Text
  fg: string
  fgMuted: string
  fgSubtle: string

  // Accent (primary actions, selection, focus)
  accent: string
  accentHover: string
  accentActive: string
  accentSubtle: string
  accentSubtle2: string
  accentBorder: string
  accentFg: string

  // Status
  danger: string
  dangerHover: string
  dangerSubtle: string
  dangerBorder: string
  dangerFg: string
  success: string
  successSubtle: string
  warning: string
  warningSubtle: string
  warningBorder: string
  warningFg: string

  // Code blocks (SQL preview)
  codeBg: string
  codeBg2: string
  codeFg: string
  codeThumb: string
  // SQL syntax highlighting inside code blocks
  codeKeyword: string
  codeType: string
  codeString: string
  codeNumber: string
  codeComment: string
  /** Selected-text background inside dark code blocks (needs its own token: the light-surface selection is unreadable there) */
  codeSelection: string

  // Shape
  radiusSm: string
  radius: string
  radiusLg: string

  // Typography
  fontSans: string
  fontMono: string
  fontSizeBase: string

  // Elevation
  shadowSm: string
  shadowMd: string
  shadowLg: string

  // Interaction
  focusRing: string
  selectionBg: string
}

/**
 * A theme is a pure token manifest: no component CSS.
 * Third-party themes can be registered through `registerTheme()` (see theme/registry.ts).
 */
export interface ThemeManifest {
  /** Unique kebab-case id, e.g. `blueprint` */
  id: string
  /** Display name (shown in the theme picker) */
  name: string
  /** One-line description (shown under the name in the theme picker) */
  description: string
  appearance: ThemeAppearance
  /** Hidden themes stay registered (existing preferences keep resolving) but are not listed in the theme picker */
  hidden?: boolean
  swatch: ThemeSwatch
  tokens: ThemeTokens
}

export const TOKEN_KEYS: readonly (keyof ThemeTokens)[] = [
  'canvas',
  'surface',
  'surface2',
  'surface3',
  'overlayBg',
  'border',
  'borderMuted',
  'borderStrong',
  'fg',
  'fgMuted',
  'fgSubtle',
  'accent',
  'accentHover',
  'accentActive',
  'accentSubtle',
  'accentSubtle2',
  'accentBorder',
  'accentFg',
  'danger',
  'dangerHover',
  'dangerSubtle',
  'dangerBorder',
  'dangerFg',
  'success',
  'successSubtle',
  'warning',
  'warningSubtle',
  'warningBorder',
  'warningFg',
  'codeBg',
  'codeBg2',
  'codeFg',
  'codeThumb',
  'codeKeyword',
  'codeType',
  'codeString',
  'codeNumber',
  'codeComment',
  'codeSelection',
  'radiusSm',
  'radius',
  'radiusLg',
  'fontSans',
  'fontMono',
  'fontSizeBase',
  'shadowSm',
  'shadowMd',
  'shadowLg',
  'focusRing',
  'selectionBg',
]