import { isVersionNewer } from 'schema-editor-bridge'

export interface UpdateNoteLine {
  kind: 'heading' | 'item' | 'text'
  text: string
}

/** Turns the Markdown-ish release notes from CHANGELOG into display lines */
export function parseReleaseNotes(raw: string | null | undefined): UpdateNoteLine[] {
  if (!raw) return []
  const clean = (value: string) =>
    value
      .replace(/\*\*/g, '')
      .replace(/`/g, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .trim()
  return raw
    .split(/\r?\n/)
    .map((line): UpdateNoteLine | null => {
      const trimmed = line.trim()
      if (!trimmed) return null
      if (trimmed.startsWith('### ')) {
        return { kind: 'heading', text: clean(trimmed.slice(4)) }
      }
      if (trimmed.startsWith('## ')) {
        return { kind: 'heading', text: clean(trimmed.slice(3)) }
      }
      if (trimmed.startsWith('- ')) {
        return { kind: 'item', text: clean(trimmed.slice(2)) }
      }
      return { kind: 'text', text: clean(trimmed) }
    })
    .filter((line): line is UpdateNoteLine => line !== null)
}

export function formatBytes(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  let size = value
  let unit = 0
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024
    unit += 1
  }
  return `${size >= 10 || unit === 0 ? Math.round(size) : size.toFixed(1)} ${units[unit]}`
}

export type UpdateChannelState = 'update' | 'current' | 'newer' | null

/** Compares a channel's latest version with the running version */
export function channelState(
  latestVersion: string | null,
  currentVersion: string,
): UpdateChannelState {
  if (!latestVersion) return null
  if (isVersionNewer(latestVersion, currentVersion)) return 'update'
  if (isVersionNewer(currentVersion, latestVersion)) return 'newer'
  return 'current'
}
