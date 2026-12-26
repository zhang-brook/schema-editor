import type { ThemeManifest } from '../types'

/** Warm paper light theme: ink primary buttons, serif-leaning headings, cinnabar live dot */
export const paperTheme: ThemeManifest = {
  id: 'paper',
  name: '纸本 Paper',
  description: '暖纸底墨色字，安静耐看',
  appearance: 'light',
  swatch: { bg: '#f4f2ec', accent: '#1f1d1a', live: '#c2410c' },
  tokens: {
    accent: '#1f1d1a',
    accentHover: '#000000',
    accentActive: '#000000',
    accentSubtle: '#f1eee7',
    accentSubtle2: '#f8f6f1',
    accentBorder: '#cfc8b8',
    accentFg: '#fffefb',

    danger: '#b3261e',
    dangerHover: '#8c1d17',
    dangerSubtle: '#fbeeec',
    dangerBorder: '#efc4bf',
    dangerFg: '#ffffff',

    success: '#0d7c70',
    successSubtle: '#e3f4f1',

    warning: '#9a5b13',
    warningSubtle: '#f8efe0',
    warningBorder: '#e8d2ad',
    warningFg: '#fffefb',

    canvas: '#f4f2ec',
    surface: '#fffefb',
    surface2: '#faf8f3',
    surface3: '#f2efe7',
    overlayBg: 'rgba(28, 25, 20, 0.45)',

    border: '#e6e1d6',
    borderMuted: '#ece8de',
    borderStrong: '#cfc8b8',

    fg: '#1d1b18',
    fgMuted: '#6d675c',
    fgSubtle: '#9c9588',

    codeBg: '#1d1b18',
    codeBg2: '#26231f',
    codeFg: '#ede9df',
    codeThumb: '#45403a',
    codeKeyword: '#e07a5f',
    codeType: '#7fb7be',
    codeString: '#9dbb7c',
    codeNumber: '#e6b566',
    codeComment: '#8c8273',
    codeSelection: 'rgba(224, 122, 95, 0.45)',

    radiusSm: '6px',
    radius: '8px',
    radiusLg: '14px',

    fontSans: '"Noto Sans SC", "PingFang SC", "Microsoft YaHei", "Segoe UI", sans-serif',
    fontMono: '"JetBrains Mono", ui-monospace, SFMono-Regular, Consolas, monospace',
    fontSizeBase: '14px',

    shadowSm: '0 1px 2px rgba(61, 50, 28, 0.05)',
    shadowMd: '0 6px 18px rgba(61, 50, 28, 0.10)',
    shadowLg: '0 18px 44px rgba(61, 50, 28, 0.16)',

    focusRing: '0 0 0 3px rgba(31, 29, 26, 0.20)',
    selectionBg: 'rgba(194, 65, 12, 0.20)',
  },
}