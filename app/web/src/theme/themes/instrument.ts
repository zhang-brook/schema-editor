import type { ThemeManifest } from '../types'

/** Dark instrument theme: graphite panels, electric blue signals, tight 4px radii, mono-led data */
export const instrumentTheme: ThemeManifest = {
  id: 'instrument',
  name: '仪表 Instrument',
  description: '深色高密度，等宽数据视图',
  appearance: 'dark',
  swatch: { bg: '#0b0d11', accent: '#4d8dff', live: '#3ddc97' },
  tokens: {
    accent: '#4d8dff',
    accentHover: '#6ba0ff',
    accentActive: '#8bb6ff',
    accentSubtle: 'rgba(77, 141, 255, 0.14)',
    accentSubtle2: 'rgba(77, 141, 255, 0.08)',
    accentBorder: 'rgba(77, 141, 255, 0.45)',
    accentFg: '#08111f',

    danger: '#f87171',
    dangerHover: '#ef4444',
    dangerSubtle: 'rgba(248, 113, 113, 0.12)',
    dangerBorder: 'rgba(248, 113, 113, 0.36)',
    dangerFg: '#450a0a',

    success: '#3ddc97',
    successSubtle: 'rgba(61, 220, 151, 0.12)',

    warning: '#f0b45a',
    warningSubtle: 'rgba(240, 180, 90, 0.12)',
    warningBorder: 'rgba(240, 180, 90, 0.36)',
    warningFg: '#2a1a02',

    canvas: '#0b0d11',
    surface: '#12151b',
    surface2: '#171b22',
    surface3: '#1d222b',
    overlayBg: 'rgba(0, 0, 0, 0.62)',

    border: '#242a34',
    borderMuted: '#1c2129',
    borderStrong: '#38404d',

    fg: '#e7ebf3',
    fgMuted: '#8591a5',
    fgSubtle: '#5b6577',

    codeBg: '#090b0f',
    codeBg2: '#0d1016',
    codeFg: '#d5deea',
    codeThumb: '#26303f',
    codeKeyword: '#6ea8ff',
    codeType: '#3ddc97',
    codeString: '#f0b45a',
    codeNumber: '#f472b6',
    codeComment: '#5b6577',
    codeSelection: 'rgba(77, 141, 255, 0.45)',

    radiusSm: '4px',
    radius: '4px',
    radiusLg: '8px',

    fontSans: '"Inter", "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
    fontMono: '"JetBrains Mono", ui-monospace, Consolas, monospace',
    fontSizeBase: '12.5px',

    shadowSm: '0 1px 2px rgba(0, 0, 0, 0.45)',
    shadowMd: '0 4px 14px rgba(0, 0, 0, 0.5), 0 12px 28px rgba(0, 0, 0, 0.5)',
    shadowLg: '0 16px 48px rgba(0, 0, 0, 0.62)',

    focusRing: '0 0 0 3px rgba(77, 141, 255, 0.34)',
    selectionBg: 'rgba(77, 141, 255, 0.30)',
  },
}