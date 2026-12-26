import type { ThemeManifest } from '../types'

/**
 * Legacy light theme (pre theme-picker). Kept during the refactor so existing users
 * see no visual change; retired once `blueprint` becomes the default.
 */
export const classicLightTheme: ThemeManifest = {
  id: 'classic-light',
  name: '经典浅色',
  description: '重构前的浅色主题',
  appearance: 'light',
  hidden: true,
  swatch: { bg: '#fafafa', accent: '#3a72c4', live: '#16a34a' },
  tokens: {
    accent: '#3a72c4',
    accentHover: '#2f5fa8',
    accentActive: '#29529a',
    accentSubtle: '#e9f1fb',
    accentSubtle2: '#f3f8fe',
    accentBorder: '#b6d0ee',
    accentFg: '#ffffff',

    danger: '#dc2626',
    dangerHover: '#b91c1c',
    dangerSubtle: '#fef2f2',
    dangerBorder: '#fecaca',
    dangerFg: '#ffffff',

    success: '#16a34a',
    successSubtle: '#f0fdf4',

    warning: '#d97706',
    warningSubtle: '#fffbeb',
    warningBorder: '#fde68a',
    warningFg: '#ffffff',

    canvas: '#fafafa',
    surface: '#ffffff',
    surface2: '#f7f7f8',
    surface3: '#f0f0f2',
    overlayBg: 'rgba(24, 24, 27, 0.45)',

    border: '#e4e4e7',
    borderMuted: '#ededf0',
    borderStrong: '#d4d4d8',

    fg: '#18181b',
    fgMuted: '#71717a',
    fgSubtle: '#a1a1aa',

    codeBg: '#0d1117',
    codeBg2: '#161b22',
    codeFg: '#c9d1d9',
    codeThumb: '#30363d',
    codeKeyword: '#ff7b72',
    codeType: '#ffa657',
    codeString: '#a5d6ff',
    codeNumber: '#79c0ff',
    codeComment: '#8b949e',
    codeSelection: 'rgba(56, 139, 253, 0.45)',

    radiusSm: '6px',
    radius: '8px',
    radiusLg: '10px',

    fontSans:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", "Helvetica Neue", "PingFang SC", "Microsoft YaHei", Arial, sans-serif',
    fontMono:
      '"JetBrains Mono", "Fira Code", ui-monospace, SFMono-Regular, "Consolas", "Monaco", "Courier New", monospace',
    fontSizeBase: '13px',

    shadowSm: '0 1px 2px rgba(24, 24, 27, 0.05), 0 1px 3px rgba(24, 24, 27, 0.05)',
    shadowMd: '0 4px 12px rgba(24, 24, 27, 0.08), 0 12px 28px rgba(24, 24, 27, 0.10)',
    shadowLg: '0 16px 48px rgba(24, 24, 27, 0.16)',

    focusRing: '0 0 0 3px rgba(58, 114, 196, 0.28)',
    selectionBg: 'rgba(58, 114, 196, 0.26)',
  },
}