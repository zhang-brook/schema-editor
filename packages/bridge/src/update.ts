import config from '../../../project.config.json'

export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'cancelling'
  | 'downloaded'
  | 'not-available'
  | 'error'
  | 'unsupported'

export type UpdateUnsupportedReason = 'development' | 'platform'

/** Which source the installer bytes should come from: direct GitHub, a mirror, or auto (GitHub first, mirrors as fallback) */
export type UpdateDownloadSource = 'auto' | 'github' | 'mirror'

/** Where the channel metadata (latest*.yml) was read from */
export type UpdateMetadataSource = 'github' | 'self-hosted'

/** Release line the user picked when both a stable and a prerelease update are available */
export type UpdateChannel = 'stable' | 'alpha'

export type UpdateMirror =
  | { kind: 'cnb'; repo: string; tag: string }
  | { kind: 'github-proxy'; base: string }

/** One mirror tier: mirrors inside a tier are probed concurrently, tiers are tried in order */
export type UpdateMirrorTier = readonly UpdateMirror[]

export interface UpdateSnapshot {
  status: UpdateStatus
  currentVersion: string
  version: string | null
  stableVersion: string | null
  prereleaseVersion: string | null
  releaseNotes: string | null
  releaseDate: string | null
  /** Download progress, 0-1 */
  progress: number | null
  transferred: number | null
  total: number | null
  bytesPerSecond: number | null
  error: string | null
  reason: UpdateUnsupportedReason | null
  manualDownloadUrl: string
  metadataSource: UpdateMetadataSource | null
  metadataUrl: string | null
  downloadUrl: string | null
}

export const PROJECT_REPOSITORY = config.repository

const PROJECT_REPOSITORY_SLUG = `${config.repository.owner}/${config.repository.repo}`

export const GITHUB_REPO_URL = `https://github.com/${PROJECT_REPOSITORY_SLUG}`
export const GITHUB_RELEASES_URL = `${GITHUB_REPO_URL}/releases`
export const GITHUB_LATEST_RELEASE_URL = `${GITHUB_RELEASES_URL}/latest`
export const GITHUB_RELEASES_FEED_URL = `${GITHUB_RELEASES_URL}.atom`

export function githubReleaseTagUrl(tag: string): string {
  return `${GITHUB_RELEASES_URL}/tag/${tag}`
}

export function githubReleaseDownloadUrl(tag: string, asset: string): string {
  return `${GITHUB_RELEASES_URL}/download/${tag}/${asset}`
}

/**
 * First-party metadata source used when github.com is unreachable.
 * Channel files (latest*.yml, alpha*.yml) are uploaded there at release time.
 * null disables the fallback until that host is configured.
 */
const configuredMetadataBaseUrl: unknown = config.update.metadataBaseUrl
export const UPDATE_METADATA_BASE_URL: string | null =
  typeof configuredMetadataBaseUrl === 'string' && configuredMetadataBaseUrl.trim().length > 0
    ? configuredMetadataBaseUrl.trim().replace(/\/+$/, '')
    : null

export const CNB_ORIGIN = 'https://cnb.cool'

/**
 * The URL a CNB release mirror serves `asset` from, e.g.
 * https://cnb.cool/<org>/<repo>/-/releases/download/<tag>/<file name>
 */
export function cnbReleaseAssetUrl(mirror: { repo: string; tag: string }, asset: string): string {
  return `${CNB_ORIGIN}/${mirror.repo}/-/releases/download/${encodeURIComponent(mirror.tag)}/${encodeURIComponent(asset)}`
}

// Parsed at module load so a malformed project.config.json fails at build time
// instead of silently disabling a mirror at runtime.
function parseMirror(entry: unknown, tierIndex: number): UpdateMirror {
  if (entry && typeof entry === 'object') {
    const mirror = entry as Record<string, unknown>
    if (
      mirror.kind === 'cnb' &&
      typeof mirror.repo === 'string' &&
      mirror.repo.length > 0 &&
      typeof mirror.tag === 'string' &&
      mirror.tag.length > 0
    ) {
      return { kind: 'cnb', repo: mirror.repo, tag: mirror.tag }
    }
    if (
      mirror.kind === 'github-proxy' &&
      typeof mirror.base === 'string' &&
      mirror.base.length > 0
    ) {
      return { kind: 'github-proxy', base: mirror.base }
    }
  }
  throw new Error(
    `Invalid update mirror in project.config.json (tier ${tierIndex}): ${JSON.stringify(entry)}`,
  )
}

function parseMirrorTier(tier: unknown, tierIndex: number): UpdateMirrorTier {
  if (!Array.isArray(tier) || tier.length === 0) {
    throw new Error(
      `Invalid update mirror tier in project.config.json (tier ${tierIndex}): expected a non-empty array`,
    )
  }
  return tier.map(entry => parseMirror(entry, tierIndex))
}

export const UPDATE_MIRROR_TIERS: readonly UpdateMirrorTier[] = (
  config.update.mirrors as readonly unknown[]
).map(parseMirrorTier)

interface ParsedVersion {
  numbers: number[]
  prerelease: string[]
}

function parseVersion(value: string): ParsedVersion {
  const [core = '', prerelease] = value.replace(/^v/, '').split('-', 2)
  const numbers = core
    .split('.')
    .map(part => Number.parseInt(part, 10))
    .map(part => (Number.isFinite(part) ? part : 0))
  return {
    numbers,
    prerelease: prerelease ? prerelease.split('.') : [],
  }
}

function comparePrereleaseIdentifier(left: string, right: string): number {
  const leftNumber = /^\d+$/.test(left) ? Number(left) : null
  const rightNumber = /^\d+$/.test(right) ? Number(right) : null
  if (leftNumber !== null && rightNumber !== null) return leftNumber - rightNumber
  // Numeric identifiers rank below alphanumeric ones.
  if (leftNumber !== null) return -1
  if (rightNumber !== null) return 1
  if (left === right) return 0
  return left > right ? 1 : -1
}

/** Returns true when `candidate` is a newer semver-ish version than `current` */
export function isVersionNewer(candidate: string, current: string): boolean {
  const next = parseVersion(candidate)
  const base = parseVersion(current)
  const length = Math.max(next.numbers.length, base.numbers.length)
  for (let index = 0; index < length; index += 1) {
    const left = next.numbers[index] ?? 0
    const right = base.numbers[index] ?? 0
    if (left !== right) return left > right
  }
  // A release outranks any prerelease of the same core version.
  if (next.prerelease.length === 0 || base.prerelease.length === 0) {
    return next.prerelease.length === 0 && base.prerelease.length > 0
  }
  const prereleaseLength = Math.max(next.prerelease.length, base.prerelease.length)
  for (let index = 0; index < prereleaseLength; index += 1) {
    const left = next.prerelease[index]
    const right = base.prerelease[index]
    if (left === undefined) return false
    if (right === undefined) return true
    const compared = comparePrereleaseIdentifier(left, right)
    if (compared !== 0) return compared > 0
  }
  return false
}