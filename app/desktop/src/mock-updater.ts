import { githubReleaseDownloadUrl } from 'schema-editor-bridge'
import type {
  ReleaseChannels,
  UpdateCancellationToken,
  UpdateCheckResultLike,
  UpdateFeedOptions,
  UpdateInfoWithFilesLike,
  UpdaterAdapter,
} from './update-service'

export type MockUpdateScenario = 'available' | 'none' | 'error'

export interface MockUpdateConfig {
  scenario: MockUpdateScenario
  currentVersion: string
  stableVersion: string
  prereleaseVersion: string
  // Overrides the version returned by the check, independent of channel display.
  activeVersion: string | null
  delayMs: number
}

const ASSET_SIZE = 24 * 1024 * 1024
const DOWNLOAD_STEP_MS = 120

function bumpPatch(version: string): string {
  const [major = 0, minor = 0, patch = 0] = version
    .split('.')
    .map(part => Number.parseInt(part, 10) || 0)
  return `${major}.${minor}.${patch + 1}`
}

function nextAlphaVersion(version: string): string {
  const parts = version.split('-', 2)
  const core = parts[0] ?? version
  const prerelease = parts[1]
  if (!prerelease) return `${bumpPatch(core)}-alpha.1`
  const numbered = /^(.*?)(\d+)$/.exec(prerelease)
  return numbered
    ? `${core}-${numbered[1] ?? ''}${Number(numbered[2] ?? 0) + 1}`
    : `${core}-${prerelease}.1`
}

// Only called from an unpackaged app. An unknown or missing value leaves the
// real updater in place, so a typo can never silently mock a packaged build.
export function readMockUpdateConfig(
  currentVersion: string,
  env: NodeJS.ProcessEnv = process.env,
): MockUpdateConfig | null {
  const scenario = env.SCHEMA_EDITOR_MOCK_UPDATE?.trim().toLowerCase()
  if (scenario !== 'available' && scenario !== 'none' && scenario !== 'error') {
    return null
  }

  const core = (currentVersion.split('-', 1)[0] ?? currentVersion).trim()
  const isPrerelease = currentVersion.includes('-')
  const stableVersion = isPrerelease ? core : bumpPatch(core)
  const prereleaseVersion = isPrerelease
    ? nextAlphaVersion(currentVersion)
    : `${bumpPatch(core)}-alpha.1`
  const delay = Number(env.SCHEMA_EDITOR_MOCK_UPDATE_DELAY_MS ?? 700)

  return {
    scenario,
    currentVersion,
    stableVersion: env.SCHEMA_EDITOR_MOCK_UPDATE_STABLE_VERSION?.trim() || stableVersion,
    prereleaseVersion:
      env.SCHEMA_EDITOR_MOCK_UPDATE_ALPHA_VERSION?.trim() || prereleaseVersion,
    activeVersion: env.SCHEMA_EDITOR_MOCK_UPDATE_VERSION?.trim() || null,
    delayMs: Number.isFinite(delay) ? Math.max(0, delay) : 700,
  }
}

export function mockReleaseChannels(config: MockUpdateConfig): ReleaseChannels {
  return {
    stableVersion: config.stableVersion,
    prereleaseVersion: config.prereleaseVersion,
  }
}

export function createMockCancellationToken(): UpdateCancellationToken {
  let cancelled = false
  return {
    get isCancelled() {
      return cancelled
    },
    cancel() {
      cancelled = true
    },
    dispose() {
      // Nothing to release.
    },
  }
}

function wait(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function installerName(version: string, platform: string): string {
  if (platform === 'linux') return `schema-editor-v${version}-linux-x86_64.AppImage`
  return `schema-editor-v${version}-windows-x64-setup.exe`
}

// Drives the real UpdateService through its UpdaterAdapter seam. No network,
// no installer: events, progress and cancellation behave like electron-updater.
export function createMockUpdater(
  config: MockUpdateConfig,
  platform: string = process.platform,
): UpdaterAdapter {
  const listeners = new Map<string, ((...args: never[]) => void)[]>()

  function emit(event: string, payload: unknown): void {
    for (const listener of listeners.get(event) ?? []) {
      ;(listener as (value: unknown) => void)(payload)
    }
  }

  const updater: UpdaterAdapter = {
    autoDownload: false,
    autoInstallOnAppQuit: true,
    allowPrerelease: false,

    on(event: string, listener: (...args: never[]) => void): UpdaterAdapter {
      const list = listeners.get(event) ?? []
      list.push(listener)
      listeners.set(event, list)
      return updater
    },

    async checkForUpdates(): Promise<UpdateCheckResultLike | null> {
      await wait(config.delayMs)
      if (config.scenario === 'error') {
        throw new Error('[mock] simulated update check failure')
      }
      if (config.scenario === 'none') {
        emit('update-not-available', { version: config.currentVersion })
        return null
      }

      const version =
        config.activeVersion ??
        (updater.allowPrerelease ? config.prereleaseVersion : config.stableVersion)
      const info: UpdateInfoWithFilesLike = {
        version,
        releaseNotes: [
          '### Local mock update',
          '',
          `- Target channel: ${updater.allowPrerelease ? 'alpha' : 'stable'}`,
          '- No file is actually downloaded or installed',
        ].join('\n'),
        releaseDate: new Date().toISOString(),
        files: [
          {
            url: installerName(version, platform),
            sha512: 'mock-sha512',
            size: ASSET_SIZE,
          },
        ],
      }
      updater.updateInfoAndProvider = {
        info,
        provider: {
          resolveFiles: value =>
            ((value as UpdateInfoWithFilesLike).files ?? []).map(file => ({
              url: new URL(githubReleaseDownloadUrl(`v${value.version}`, file.url)),
              info: file,
            })),
        },
      }
      emit('update-available', info)
      return { updateInfo: info }
    },

    async downloadUpdate(token?: UpdateCancellationToken): Promise<void> {
      if (config.scenario !== 'available' || !updater.updateInfoAndProvider) {
        throw new Error('[mock] NO_UPDATE_AVAILABLE')
      }
      const info = updater.updateInfoAndProvider.info
      for (let percent = 10; percent <= 100; percent += 10) {
        if (token?.isCancelled) return
        await wait(DOWNLOAD_STEP_MS)
        if (token?.isCancelled) return
        emit('download-progress', {
          percent,
          transferred: Math.round((ASSET_SIZE * percent) / 100),
          total: ASSET_SIZE,
          bytesPerSecond: Math.round(ASSET_SIZE / 10 / (DOWNLOAD_STEP_MS / 1000)),
        })
      }
      emit('update-downloaded', info)
    },

    quitAndInstall(): void {
      console.info('[Schema Editor][mock] install requested; no installer was launched')
    },

    setFeedURL(_options: string | UpdateFeedOptions): void {
      // The mock never reads a remote feed.
    },
  }

  return updater
}