import { describe, expect, it } from 'vitest'
import { isVersionNewer } from 'schema-editor-bridge'
import { channelState, formatBytes, parseReleaseNotes } from './update'

describe('isVersionNewer', () => {
  it('compares stable versions numerically', () => {
    expect(isVersionNewer('0.12.0', '0.11.1')).toBe(true)
    expect(isVersionNewer('0.11.1', '0.11.1')).toBe(false)
    expect(isVersionNewer('0.11.0', '0.11.1')).toBe(false)
    expect(isVersionNewer('1.0.0', '0.99.99')).toBe(true)
  })

  it('orders prereleases below the release and increments alpha numbers', () => {
    expect(isVersionNewer('0.12.0', '0.12.0-alpha.1')).toBe(true)
    expect(isVersionNewer('0.12.0-alpha.1', '0.12.0')).toBe(false)
    expect(isVersionNewer('0.12.0-alpha.2', '0.12.0-alpha.1')).toBe(true)
    expect(isVersionNewer('0.12.0-beta.1', '0.12.0-alpha.9')).toBe(true)
    expect(isVersionNewer('0.12.0-alpha.10', '0.12.0-alpha.9')).toBe(true)
    expect(isVersionNewer('v0.12.0', '0.11.1')).toBe(true)
  })
})

describe('channelState', () => {
  it('returns null when the channel has no version', () => {
    expect(channelState(null, '0.11.1')).toBeNull()
  })

  it('reports update, current and newer against the running version', () => {
    expect(channelState('0.12.0', '0.11.1')).toBe('update')
    expect(channelState('0.11.1', '0.11.1')).toBe('current')
    expect(channelState('0.11.0', '0.11.1')).toBe('newer')
  })
})

describe('parseReleaseNotes', () => {
  it('turns changelog markdown into headings, items and plain lines', () => {
    const lines = parseReleaseNotes(
      [
        '## v0.12.0',
        '',
        '- **feat**: add `update` dialog',
        '- fix: [link](https://example.test)',
        '',
        'Plain line',
      ].join('\n'),
    )
    expect(lines).toEqual([
      { kind: 'heading', text: 'v0.12.0' },
      { kind: 'item', text: 'feat: add update dialog' },
      { kind: 'item', text: 'fix: link' },
      { kind: 'text', text: 'Plain line' },
    ])
  })

  it('returns an empty list without notes', () => {
    expect(parseReleaseNotes(null)).toEqual([])
    expect(parseReleaseNotes('')).toEqual([])
  })
})

describe('formatBytes', () => {
  it('formats byte counts with sensible precision', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(1024 * 1024)).toBe('1.0 MB')
    expect(formatBytes(24 * 1024 * 1024)).toBe('24 MB')
  })
})
