import type { ThemeManifest } from '../types'

/**
 * Legacy dark theme (pre theme-picker). Kept during the refactor so existing users
 * see no visual change; retired once `instrument` becomes the system dark default.
 */
export const classicDarkTheme: ThemeManifest = {
  id: 'classic-dark',
  name: '经典深色',
  description: '重构前的深色主题',
  appearance: 'dark',
  hidden: true,
  swatch: { bg: '#121214', accent: '#4d85d5', live: '#4ade80' },
  tokens: {
    accent: '#4d85d5',
    accentHover: '#6e9bdd',
    accentActive: '#8bafe3',
    accentSubtle: 'rgba(77, 133, 213, 0.16)',
    accentSubtle2: 'rgba(77, 133, 213, 0.08)',
    accentBorder: 'rgba(77, 133, 213, 0.42)',
    accentFg: '#ffffff',

    danger: '#f87171',
    dangerHover: '#ef4444',
    dangerSubtle: 'rgba(248, 113, 113, 0.12)',
    dangerBorder: 'rgba(248, 113, 113, 0.36)',
    dangerFg: '#450a0a',

    success: '#4ade80',
    successSubtle: 'rgba(74, 222, 128, 0.12)',

    warning: '#fbbf24',
    warningSubtle: 'rgba(251, 191, 36, 0.12)',
    warningBorder: 'rgba(251, 191, 36, 0.36)',
    warningFg: '#451a03',

    canvas: '#121214',
    surface: '#18181b',
    surface2: '#1c1c20',
    surface3: '#26262b',
    overlayBg: 'rgba(0, 0, 0, 0.6)',

    border: '#27272a',
    borderMuted: '#212125',
    borderStrong: '#3f3f46',

    fg: '#e4e4e7',
    fgMuted: '#a1a1aa',
    fgSubtle: '#71717a',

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

    shadowSm: '0 1px 2px rgba(0, 0, 0, 0.45), 0 1px 3px rgba(0, 0, 0, 0.35)',
    shadowMd: '0 4px 12px rgba(0, 0, 0, 0.45), 0 12px 28px rgba(0, 0, 0, 0.5)',
    shadowLg: '0 16px 48px rgba(0, 0, 0, 0.6)',

    focusRing: '0 0 0 3px rgba(77, 133, 213, 0.38)',
    selectionBg: 'rgba(77, 133, 213, 0.32)',
  },
}