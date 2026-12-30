import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  GITHUB_LATEST_RELEASE_URL,
  githubReleaseDownloadUrl,
  githubReleaseTagUrl,
  type UpdateMirrorTier,
  type UpdateSnapshot,
} from 'schema-editor-bridge'
import {
  createUpdateService,
  getUnsupportedReason,
  parseReleaseFeed,
  type UpdateCancellationToken,
  type UpdateCheckResultLike,
  type UpdateFeedOptions,
  type UpdateInfoWithFilesLike,
  type UpdaterAdapter,
  type UpdateRuntime,
} from './update-service'

const INSTALLER_ASSET = 'schema-editor-v1.3.0-windows-x64-setup.exe'
const GITHUB_INSTALLER_URL = githubReleaseDownloadUrl('v1.3.0', INSTALLER_ASSET)
const METADATA_BASE = 'https://updates.example.test'
const GITHUB_FEED = { provider: 'github', owner: 'zhang-brook', repo: 'schema-editor' }

class FakeCancellationToken implements UpdateCancellationToken {
  cancel = vi.fn()
  dispose = vi.fn()
}

class FakeUpdater implements UpdaterAdapter {
  autoDownload = true
  autoInstallOnAppQuit = false
  allowPrerelease = false
  updateInfoAndProvider: UpdaterAdapter['updateInfoAndProvider'] = null
  disableDifferentialDownload = false
  checkForUpdates = vi.fn<() => Promise<UpdateCheckResultLike | null>>(async () => null)
  downloadUpdate = vi.fn<(cancellationToken?: UpdateCancellationToken) => Promise<unknown>>(
    async () => undefined,
  )
  quitAndInstall = vi.fn<(isSilent?: boolean, isForceRunAfter?: boolean) => void>()
  setFeedURL = vi.fn<(options: string | UpdateFeedOptions) => void>()

  private listeners = new Map<string, ((...args: never[]) => void)[]>()

  on(event: string, listener: (...args: never[]) => void): this {
    const list = this.listeners.get(event) ?? []
    list.push(listener)
    this.listeners.set(event, list)
    return this
  }

  emit(event: string, payload: unknown): void {
    for (const listener of this.listeners.get(event) ?? []) {
      ;(listener as (value: unknown) => void)(payload)
    }
  }
}

const runtime = (overrides: Partial<UpdateRuntime> = {}): UpdateRuntime => ({
  currentVersion: '1.2.3',
  platform: 'win32',
  isPackaged: true,
  appImage: false,
  portable: false,
  ...overrides,
})

function setup(
  overrides: Partial<UpdateRuntime> = {},
  options: {
    metadataBaseUrl?: string
    mirrorTiers?: readonly UpdateMirrorTier[]
  } = {},
) {
  const updater = new FakeUpdater()
  const events: UpdateSnapshot[] = []
  const cancellationTokens: FakeCancellationToken[] = []
  const service = createUpdateService(
    updater,
    runtime(overrides),
    snapshot => {
      events.push(snapshot)
    },
    {
      ...options,
      createCancellationToken: () => {
        const token = new FakeCancellationToken()
        cancellationTokens.push(token)
        return token
      },
    },
  )
  return { updater, service, events, cancellationTokens }
}

function provideUpdateFiles(updater: FakeUpdater, version = '1.3.0'): void {
  const asset = `schema-editor-v${version}-windows-x64-setup.exe`
  updater.updateInfoAndProvider = {
    info: {
      version,
      files: [{ url: asset, sha512: 'github-checksum', size: 1000 }],
    },
    provider: {
      resolveFiles: info =>
        ((info as UpdateInfoWithFilesLike).files ?? []).map(file => ({
          url: new URL(githubReleaseDownloadUrl(`v${version}`, file.url)),
          info: file,
        })),
    },
  }
}

function releaseFeed(tags: string[]): string {
  const entries = tags
    .map(
      tag =>
        `<entry><link rel="alternate" type="text/html" href="${githubReleaseTagUrl(tag)}"/></entry>`,
    )
    .join('')
  return `<feed>${entries}</feed>`
}

function stubGithubReachable(reachable = true) {
  const fetchMock = vi.fn(async (input: string | URL | Request) => {
    if (!reachable && String(input) === GITHUB_LATEST_RELEASE_URL) {
      throw new DOMException('The operation was aborted due to timeout', 'TimeoutError')
    }
    return new Response('{}', { status: 200 })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function stubMirrorProbe(totalSize = 1000) {
  const fetchMock = vi.fn(async () => {
    return new Response(null, {
      status: 206,
      headers: {
        'content-type': 'application/octet-stream',
        'content-range': `bytes 0-0/${totalSize}`,
      },
    })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('parseReleaseFeed', () => {
  it('takes the newest stable and prerelease tags in feed order', () => {
    const feed = releaseFeed([
      'v0.12.0-alpha.5',
      'v0.12.0',
      'v0.11.1',
      'v0.12.0-alpha.4',
      'v0.11.0',
    ])

    expect(parseReleaseFeed(feed)).toEqual({
      stableVersion: '0.12.0',
      prereleaseVersion: '0.12.0-alpha.5',
    })
  })

  it('leaves channels missing from the feed empty', () => {
    expect(parseReleaseFeed(releaseFeed(['v0.11.1', 'v0.11.0']))).toEqual({
      stableVersion: '0.11.1',
      prereleaseVersion: null,
    })
    expect(parseReleaseFeed('not xml')).toEqual({
      stableVersion: null,
      prereleaseVersion: null,
    })
  })
})

describe('getUnsupportedReason', () => {
  it('reports development builds', () => {
    expect(getUnsupportedReason(runtime({ isPackaged: false }))).toBe('development')
  })

  it('supports packaged Windows installers and Linux AppImage only', () => {
    expect(getUnsupportedReason(runtime())).toBeNull()
    expect(getUnsupportedReason(runtime({ platform: 'linux', appImage: true }))).toBeNull()
    expect(getUnsupportedReason(runtime({ platform: 'linux' }))).toBe('platform')
    expect(getUnsupportedReason(runtime({ platform: 'darwin' }))).toBe('platform')
    expect(getUnsupportedReason(runtime({ portable: true }))).toBe('platform')
  })
})

describe('createUpdateService', () => {
  it('configures the updater and starts unsupported in development', async () => {
    const { updater, service } = setup({ isPackaged: false })

    expect(updater.autoDownload).toBe(false)
    expect(updater.autoInstallOnAppQuit).toBe(true)
    expect(service.getState()).toMatchObject({
      status: 'unsupported',
      reason: 'development',
      currentVersion: '1.2.3',
    })

    const state = await service.check()
    expect(state.status).toBe('unsupported')
    expect(updater.checkForUpdates).not.toHaveBeenCalled()
  })

  it('does not download automatically while checking and reports the new version', async () => {
    const { updater, service } = setup()
    stubGithubReachable(true)
    updater.checkForUpdates.mockImplementation(async () => {
      updater.emit('update-available', {
        version: '1.3.0',
        releaseNotes: '## v1.3.0\n\n- new update dialog',
        releaseDate: '2026-12-28T00:00:00.000Z',
      })
      return null
    })
    provideUpdateFiles(updater)

    const state = await service.check()

    expect(state).toMatchObject({
      status: 'available',
      version: '1.3.0',
      releaseNotes: '## v1.3.0\n\n- new update dialog',
      metadataSource: 'github',
      downloadUrl: GITHUB_INSTALLER_URL,
    })
    expect(updater.downloadUpdate).not.toHaveBeenCalled()
  })

  it('uses the check result when no update-available event fires', async () => {
    const { updater, service } = setup()
    stubGithubReachable(true)
    updater.checkForUpdates.mockResolvedValue({
      updateInfo: { version: '1.3.0' },
    })

    const state = await service.check()

    expect(state).toMatchObject({ status: 'available', version: '1.3.0' })
  })

  it('reports up-to-date versions as not available', async () => {
    const { updater, service } = setup()
    stubGithubReachable(true)
    updater.checkForUpdates.mockImplementation(async () => {
      updater.emit('update-not-available', { version: '1.2.3' })
      return null
    })

    const state = await service.check()

    expect(state).toMatchObject({
      status: 'not-available',
      version: '1.2.3',
      releaseNotes: null,
    })
  })

  it('surfaces check failures and updater errors', async () => {
    const { updater, service } = setup()
    stubGithubReachable(true)
    updater.checkForUpdates.mockRejectedValue(new Error('getaddrinfo ENOTFOUND github.com'))

    const state = await service.check()

    expect(state).toMatchObject({
      status: 'error',
      error: 'getaddrinfo ENOTFOUND github.com',
    })

    updater.emit('error', new Error('bad signature'))
    expect(service.getState()).toMatchObject({ status: 'error', error: 'bad signature' })
  })

  it('goes straight to the first-party metadata when GitHub does not answer', async () => {
    const { updater, service } = setup({}, { metadataBaseUrl: METADATA_BASE })
    const fetchMock = stubGithubReachable(false)
    updater.checkForUpdates.mockImplementation(async () => {
      updater.emit('update-available', { version: '1.3.0' })
      return null
    })
    provideUpdateFiles(updater)

    const state = await service.check()

    expect(fetchMock).toHaveBeenCalledWith(
      GITHUB_LATEST_RELEASE_URL,
      expect.objectContaining({ redirect: 'follow' }),
    )
    expect(updater.setFeedURL).toHaveBeenNthCalledWith(1, {
      provider: 'generic',
      url: METADATA_BASE,
      channel: 'latest',
    })
    expect(updater.setFeedURL).toHaveBeenLastCalledWith(GITHUB_FEED)
    expect(state).toMatchObject({
      status: 'available',
      version: '1.3.0',
      metadataSource: 'self-hosted',
      metadataUrl: `${METADATA_BASE}/latest.yml`,
      downloadUrl: GITHUB_INSTALLER_URL,
    })
  })

  it('falls back to first-party metadata when the GitHub check throws', async () => {
    const { updater, service } = setup({}, { metadataBaseUrl: METADATA_BASE })
    stubGithubReachable(true)
    updater.checkForUpdates.mockRejectedValueOnce(new Error('github check failed'))
    updater.checkForUpdates.mockImplementationOnce(async () => {
      updater.emit('update-available', { version: '1.3.0' })
      return null
    })

    const state = await service.check()

    expect(updater.checkForUpdates).toHaveBeenCalledTimes(2)
    expect(state).toMatchObject({
      status: 'available',
      metadataSource: 'self-hosted',
      metadataUrl: `${METADATA_BASE}/latest.yml`,
    })
  })

  it('keeps the GitHub failure when the metadata fallback fails too', async () => {
    const { updater, service } = setup({}, { metadataBaseUrl: METADATA_BASE })
    stubGithubReachable(true)
    updater.checkForUpdates
      .mockRejectedValueOnce(new Error('github check failed'))
      .mockRejectedValueOnce(new Error('channel file missing'))

    const state = await service.check()

    expect(state).toMatchObject({ status: 'error', error: 'github check failed' })
  })

  it('follows the prerelease channel of the current version', () => {
    expect(setup({ currentVersion: '1.0.0-alpha.1' }).updater.allowPrerelease).toBe(true)
    expect(setup().updater.allowPrerelease).toBe(false)
  })

  it('lets a stable build opt into prerelease updates per check', async () => {
    const { updater, service } = setup()
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 500 })))

    await service.check()
    expect(updater.allowPrerelease).toBe(false)

    await service.check(true)
    expect(updater.allowPrerelease).toBe(true)

    await service.check()
    expect(updater.allowPrerelease).toBe(false)
  })

  it('lets an explicit channel override the channel of the current build', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 500 })))

    const stable = setup({ currentVersion: '1.0.0-alpha.1' })
    await stable.service.check(false, 'stable')
    expect(stable.updater.allowPrerelease).toBe(false)

    const alpha = setup()
    await alpha.service.check(false, 'alpha')
    expect(alpha.updater.allowPrerelease).toBe(true)
  })

  it('reports both channel versions when a prerelease check runs', async () => {
    const { updater, service } = setup()
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      if (String(input).endsWith('/releases.atom')) {
        return new Response(releaseFeed(['v1.3.1-alpha.2', 'v1.3.0', 'v1.2.3']), {
          status: 200,
        })
      }
      return new Response('{}', { status: 200 })
    })
    vi.stubGlobal('fetch', fetchMock)
    updater.checkForUpdates.mockImplementation(async () => {
      updater.emit('update-available', { version: '1.3.1-alpha.2' })
      return null
    })

    const state = await service.check(true)

    expect(state).toMatchObject({
      status: 'available',
      version: '1.3.1-alpha.2',
      stableVersion: '1.3.0',
      prereleaseVersion: '1.3.1-alpha.2',
    })
  })

  it('keeps both channel versions on a stable check when alpha is enabled', async () => {
    const { updater, service } = setup()
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      if (String(input).endsWith('/releases.atom')) {
        return new Response(releaseFeed(['v1.3.1-alpha.1', 'v1.3.0', 'v1.2.3']), {
          status: 200,
        })
      }
      return new Response('{}', { status: 200 })
    })
    vi.stubGlobal('fetch', fetchMock)
    updater.checkForUpdates.mockImplementation(async () => {
      updater.emit('update-not-available', { version: '1.3.0' })
      return null
    })

    const state = await service.check(true, 'stable')

    expect(state).toMatchObject({
      status: 'not-available',
      stableVersion: '1.3.0',
      prereleaseVersion: '1.3.1-alpha.1',
    })
  })

  it('replaces a cached alpha version with the one just checked from self-hosted metadata', async () => {
    const { updater, service } = setup(
      { currentVersion: '0.4.0-alpha.7' },
      { metadataBaseUrl: METADATA_BASE },
    )
    let offline = false
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const raw = String(input)
      if (raw === GITHUB_LATEST_RELEASE_URL || raw.endsWith('/releases.atom')) {
        if (offline) {
          throw new DOMException('The operation was aborted due to timeout', 'TimeoutError')
        }
        return new Response(releaseFeed(['v0.4.0-alpha.7', 'v0.3.0']), { status: 200 })
      }
      const url = new URL(raw)
      if (url.pathname === '/latest.yml') return new Response('version: 0.3.0')
      if (url.pathname === '/alpha.yml') {
        return new Response(`version: ${offline ? '0.4.0-alpha.8' : '0.4.0-alpha.7'}`)
      }
      return new Response('{}', { status: 200 })
    })
    vi.stubGlobal('fetch', fetchMock)
    updater.checkForUpdates.mockImplementationOnce(async () => {
      updater.emit('update-not-available', { version: '0.4.0-alpha.7' })
      return { updateInfo: { version: '0.4.0-alpha.7' } }
    })
    await service.check(true, 'alpha', true)

    // A later check cannot reach GitHub, so the cached alpha.7 from the earlier
    // check has to give way to the self-hosted channel's alpha.8.
    offline = true
    updater.checkForUpdates.mockImplementationOnce(async () => {
      updater.emit('update-available', { version: '0.4.0-alpha.8' })
      return { updateInfo: { version: '0.4.0-alpha.8' } }
    })

    const state = await service.check(true, 'alpha', true)

    expect(state).toMatchObject({
      status: 'available',
      version: '0.4.0-alpha.8',
      metadataSource: 'self-hosted',
      stableVersion: '0.3.0',
      prereleaseVersion: '0.4.0-alpha.8',
    })
    // The self-hosted bucket sits behind a CDN, so each channel file read must
    // carry a fresh timestamp query to bypass its cache.
    const channelRequests = fetchMock.mock.calls
      .map(([input]) => new URL(String(input)))
      .filter(url => url.pathname === '/latest.yml' || url.pathname === '/alpha.yml')
    expect(channelRequests.map(url => url.pathname)).toEqual(['/latest.yml', '/alpha.yml'])
    for (const url of channelRequests) {
      expect(url.searchParams.get('t')).toMatch(/^\d+$/)
    }
  })

  it('rechecks a downloaded update only when forced by a channel switch', async () => {
    const { updater, service } = setup()
    stubGithubReachable(true)
    updater.checkForUpdates.mockImplementation(async () => {
      updater.emit('update-available', { version: '1.3.0' })
      return null
    })
    updater.emit('update-downloaded', { version: '1.3.0' })

    expect((await service.check()).status).toBe('downloaded')
    expect(updater.checkForUpdates).not.toHaveBeenCalled()

    expect((await service.check(false, undefined, true)).status).toBe('available')
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(1)
  })

  it('does not start a second check while one is running', async () => {
    const { updater, service } = setup()
    stubGithubReachable(true)
    let resolveCheck: () => void = () => {}
    updater.checkForUpdates.mockImplementation(
      () =>
        new Promise(resolve => {
          resolveCheck = () => resolve(null)
        }),
    )

    const first = service.check()
    const second = await service.check()
    expect(second.status).toBe('checking')
    resolveCheck()
    await first
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(1)
  })

  it('tracks download progress through to the downloaded state', async () => {
    const { updater, service } = setup()
    updater.emit('update-available', { version: '1.3.0' })
    provideUpdateFiles(updater)
    updater.downloadUpdate.mockImplementation(async () => {
      updater.emit('download-progress', {
        percent: 45.6,
        transferred: 456,
        total: 1000,
        bytesPerSecond: 120,
      })
      updater.emit('update-downloaded', { version: '1.3.0' })
    })

    await service.download()

    expect(service.getState()).toMatchObject({
      status: 'downloaded',
      version: '1.3.0',
      progress: 1,
      transferred: 456,
      total: 1000,
      bytesPerSecond: 120,
    })
  })

  it('cancels an active download without falling back or reporting an error', async () => {
    const { updater, service, cancellationTokens } = setup()
    updater.emit('update-available', { version: '1.3.0' })
    provideUpdateFiles(updater)
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    let rejectDownload: (error: Error) => void = () => {}
    updater.downloadUpdate.mockImplementation(
      () =>
        new Promise((_, reject) => {
          rejectDownload = reject
        }),
    )

    const pending = service.download()
    service.cancel()

    expect(service.getState()).toMatchObject({ status: 'cancelling', error: null })
    expect(cancellationTokens[0]?.cancel).toHaveBeenCalledOnce()
    updater.emit('download-progress', {
      percent: 75,
      transferred: 750,
      total: 1000,
      bytesPerSecond: 100,
    })
    expect(service.getState()).toMatchObject({ status: 'cancelling', progress: 0 })

    rejectDownload(new Error('cancelled'))
    await expect(pending).resolves.toBeUndefined()

    expect(fetchMock).not.toHaveBeenCalled()
    expect(cancellationTokens[0]?.dispose).toHaveBeenCalledOnce()
    expect(service.getState()).toMatchObject({
      status: 'available',
      progress: null,
      transferred: null,
      total: null,
      bytesPerSecond: null,
      error: null,
    })
  })

  it('refuses to download without an available update and reports download failures', async () => {
    const { updater, service } = setup()
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 503 })))

    await expect(service.download()).rejects.toThrow('NO_UPDATE_AVAILABLE')

    updater.emit('update-available', { version: '1.3.0' })
    provideUpdateFiles(updater)
    updater.downloadUpdate.mockRejectedValue(new Error('network down'))

    await expect(service.download()).rejects.toThrow('network down')
    expect(service.getState()).toMatchObject({
      status: 'error',
      error: 'network down',
    })
  })

  it('downloads from GitHub directly when the download succeeds', async () => {
    const { updater, service } = setup()
    updater.emit('update-available', { version: '1.3.0' })
    provideUpdateFiles(updater)
    const fetchMock = stubMirrorProbe()
    updater.downloadUpdate.mockImplementation(async () => {
      updater.emit('update-downloaded', { version: '1.3.0' })
    })

    await service.download()

    expect(fetchMock).not.toHaveBeenCalled()
    expect(service.getState()).toMatchObject({
      status: 'downloaded',
      downloadUrl: GITHUB_INSTALLER_URL,
    })
  })

  it('falls back to a GitHub proxy mirror when the direct download fails', async () => {
    const proxy = 'https://mirror.example.test'
    const { updater, service } = setup({}, { mirrorTiers: [[{ kind: 'github-proxy', base: proxy }]] })
    updater.emit('update-available', { version: '1.3.0' })
    provideUpdateFiles(updater)
    const fetchMock = stubMirrorProbe()
    const attemptedUrls: string[] = []
    updater.downloadUpdate.mockImplementation(async () => {
      const info = updater.updateInfoAndProvider?.info ?? { version: '1.3.0' }
      const resolved = updater.updateInfoAndProvider?.provider.resolveFiles(info) ?? []
      attemptedUrls.push(resolved[0]?.url.href ?? '')
      if (attemptedUrls.length === 1) throw new Error('direct blocked')
      updater.emit('update-downloaded', { version: '1.3.0' })
    })

    await service.download()

    expect(fetchMock).toHaveBeenCalledWith(
      `${proxy}/${GITHUB_INSTALLER_URL}`,
      expect.objectContaining({ headers: { Range: 'bytes=0-0' } }),
    )
    expect(attemptedUrls).toEqual([GITHUB_INSTALLER_URL, `${proxy}/${GITHUB_INSTALLER_URL}`])
    expect(updater.disableDifferentialDownload).toBe(false)
    expect(service.getState()).toMatchObject({
      status: 'downloaded',
      downloadUrl: `${proxy}/${GITHUB_INSTALLER_URL}`,
    })
    // The provider override is restored once the download finishes
    const restored = updater.updateInfoAndProvider?.provider.resolveFiles({
      version: '1.3.0',
      files: [{ url: INSTALLER_ASSET }],
    } as UpdateInfoWithFilesLike)
    expect(restored?.[0]?.url.href).toBe(GITHUB_INSTALLER_URL)
  })

  it('tries the CNB release mirror from the fixed tag', async () => {
    const mirror = { kind: 'cnb' as const, repo: 'abrooka/schema-editor-releases', tag: 'update' }
    const { updater, service } = setup({}, { mirrorTiers: [[mirror]] })
    updater.emit('update-available', { version: '1.3.0' })
    provideUpdateFiles(updater)
    const cnbUrl = `https://cnb.cool/${mirror.repo}/-/releases/download/update/${INSTALLER_ASSET}`
    const fetchMock = stubMirrorProbe()
    const attemptedUrls: string[] = []
    updater.downloadUpdate.mockImplementation(async () => {
      const info = updater.updateInfoAndProvider?.info ?? { version: '1.3.0' }
      const resolved = updater.updateInfoAndProvider?.provider.resolveFiles(info) ?? []
      attemptedUrls.push(resolved[0]?.url.href ?? '')
      if (attemptedUrls.length === 1) throw new Error('direct blocked')
      updater.emit('update-downloaded', { version: '1.3.0' })
    })

    await service.download()

    expect(fetchMock).toHaveBeenCalledWith(
      cnbUrl,
      expect.objectContaining({ headers: { Range: 'bytes=0-0' } }),
    )
    expect(service.getState()).toMatchObject({ status: 'downloaded', downloadUrl: cnbUrl })
  })

  it('skips a mirror that answers with the wrong installer size and tries the next tier', async () => {
    const badProxy = 'https://bad.example.test'
    const goodProxy = 'https://good.example.test'
    const { updater, service } = setup(
      {},
      {
        mirrorTiers: [
          [{ kind: 'github-proxy', base: badProxy }],
          [{ kind: 'github-proxy', base: goodProxy }],
        ],
      },
    )
    updater.emit('update-available', { version: '1.3.0' })
    provideUpdateFiles(updater)
    const probed: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input)
        probed.push(url)
        const size = url.startsWith(badProxy) ? 999 : 1000
        return new Response(null, {
          status: 206,
          headers: { 'content-range': `bytes 0-0/${size}` },
        })
      }),
    )
    let calls = 0
    updater.downloadUpdate.mockImplementation(async () => {
      calls += 1
      if (calls === 1) throw new Error('direct blocked')
      const info = updater.updateInfoAndProvider?.info ?? { version: '1.3.0' }
      const resolved = updater.updateInfoAndProvider?.provider.resolveFiles(info) ?? []
      if (!resolved[0]?.url.href.startsWith(goodProxy)) throw new Error('unexpected mirror')
      updater.emit('update-downloaded', { version: '1.3.0' })
    })

    await service.download()

    expect(probed).toContain(`${badProxy}/${GITHUB_INSTALLER_URL}`)
    expect(probed).toContain(`${goodProxy}/${GITHUB_INSTALLER_URL}`)
    expect(service.getState()).toMatchObject({
      status: 'downloaded',
      downloadUrl: `${goodProxy}/${GITHUB_INSTALLER_URL}`,
    })
  })

  it('downloads only from mirrors when the source is mirror and never touches GitHub', async () => {
    const proxy = 'https://mirror.example.test'
    const { updater, service } = setup({}, { mirrorTiers: [[{ kind: 'github-proxy', base: proxy }]] })
    updater.emit('update-available', { version: '1.3.0' })
    provideUpdateFiles(updater)
    stubMirrorProbe()
    const attemptedUrls: string[] = []
    updater.downloadUpdate.mockImplementation(async () => {
      const info = updater.updateInfoAndProvider?.info ?? { version: '1.3.0' }
      const resolved = updater.updateInfoAndProvider?.provider.resolveFiles(info) ?? []
      attemptedUrls.push(resolved[0]?.url.href ?? '')
      updater.emit('update-downloaded', { version: '1.3.0' })
    })

    await service.download('mirror')

    expect(attemptedUrls).toEqual([`${proxy}/${GITHUB_INSTALLER_URL}`])
  })

  it('installs only after a completed download and marks itself as installing', () => {
    const { updater, service } = setup()
    expect(() => service.install()).toThrow('NO_UPDATE_DOWNLOADED')
    expect(service.isInstalling()).toBe(false)

    updater.emit('update-downloaded', { version: '1.3.0' })
    service.install()

    expect(updater.quitAndInstall).toHaveBeenCalledWith(false, true)
    expect(service.isInstalling()).toBe(true)
  })
})