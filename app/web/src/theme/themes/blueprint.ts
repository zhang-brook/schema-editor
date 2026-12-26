import type { ThemeManifest } from '../types'

/** Default brand theme: cool blueprint grey, cobalt accent, crisp 1px lines, generous radii */
export const blueprintTheme: ThemeManifest = {
  id: 'blueprint',
  name: '蓝图 Blueprint',
  description: '冷调工程蓝，默认主题',
  appearance: 'light',
  swatch: { bg: '#eef1f6', accent: '#2563d4', live: '#3ddc97' },
  tokens: {
    accent: '#2563d4',
    accentHover: '#1b50b3',
    accentActive: '#164294',
    accentSubtle: '#e9f0fd',
    accentSubtle2: '#f3f7fe',
    accentBorder: '#b7cdf4',
    accentFg: '#ffffff',

    danger: '#dc2626',
    dangerHover: '#b91c1c',
    dangerSubtle: '#fef2f2',
    dangerBorder: '#fecaca',
    dangerFg: '#ffffff',

    success: '#0f9d6e',
    successSubtle: '#e4f8f0',

    warning: '#b45309',
    warningSubtle: '#fdf3e4',
    warningBorder: '#f7d9b0',
    warningFg: '#ffffff',

    canvas: '#eef1f6',
    surface: '#ffffff',
    surface2: '#f6f8fb',
    surface3: '#edf1f7',
    overlayBg: 'rgba(10, 20, 36, 0.45)',

    border: '#e2e7ef',
    borderMuted: '#e9edf3',
    borderStrong: '#c9d2e0',

    fg: '#0e1a2b',
    fgMuted: '#5b6b84',
    fgSubtle: '#8b99ae',

    codeBg: '#0e1726',
    codeBg2: '#13203a',
    codeFg: '#d7e1f0',
    codeThumb: '#2a3b57',
    codeKeyword: '#8ab4ff',
    codeType: '#5ee0d0',
    codeString: '#9fdf8f',
    codeNumber: '#f6b26b',
    codeComment: '#6b7f9e',
    codeSelection: 'rgba(59, 130, 246, 0.5)',

    radiusSm: '6px',
    radius: '8px',
    radiusLg: '12px',

    fontSans:
      '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
    fontMono: '"JetBrains Mono", "Fira Code", ui-monospace, SFMono-Regular, Consolas, monospace',
    fontSizeBase: '13px',

    shadowSm: '0 1px 2px rgba(15, 27, 45, 0.06), 0 1px 3px rgba(15, 27, 45, 0.06)',
    shadowMd: '0 4px 12px rgba(15, 27, 45, 0.08), 0 12px 28px rgba(15, 27, 45, 0.12)',
    shadowLg: '0 16px 48px rgba(15, 27, 45, 0.18)',

    focusRing: '0 0 0 3px rgba(37, 99, 212, 0.24)',
    selectionBg: 'rgba(37, 99, 212, 0.22)',
  },
}