import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createMockCancellationToken,
  createMockUpdater,
  mockReleaseChannels,
  readMockUpdateConfig,
} from './mock-updater'
import { createUpdateService, type UpdateRuntime } from './update-service'

const runtime: UpdateRuntime = {
  currentVersion: '0.11.1',
  platform: 'win32',
  isPackaged: true,
  appImage: false,
  portable: false,
}

function setupMock(scenario: 'available' | 'none' | 'error') {
  const config = readMockUpdateConfig('0.11.1', {
    SCHEMA_EDITOR_MOCK_UPDATE: scenario,
    SCHEMA_EDITOR_MOCK_UPDATE_DELAY_MS: '0',
  })
  if (!config) throw new Error('mock config missing')
  return createUpdateService(
    createMockUpdater(config, runtime.platform),
    runtime,
    () => undefined,
    {
      forceSupported: true,
      metadataBaseUrl: null,
      fetchChannels: async () => mockReleaseChannels(config),
      createCancellationToken: createMockCancellationToken,
    },
  )
}

afterEach(() => {
  vi.useRealTimers()
})

describe('readMockUpdateConfig', () => {
  it('ignores unknown or missing scenarios', () => {
    expect(readMockUpdateConfig('0.11.1', {})).toBeNull()
    expect(readMockUpdateConfig('0.11.1', { SCHEMA_EDITOR_MOCK_UPDATE: 'bogus' })).toBeNull()
  })

  it('derives the next stable and alpha versions from the current one', () => {
    const stable = readMockUpdateConfig('0.11.1', { SCHEMA_EDITOR_MOCK_UPDATE: 'available' })
    expect(stable).toMatchObject({
      scenario: 'available',
      stableVersion: '0.11.2',
      prereleaseVersion: '0.11.2-alpha.1',
    })

    const alpha = readMockUpdateConfig('0.11.2-alpha.3', {
      SCHEMA_EDITOR_MOCK_UPDATE: 'available',
    })
    expect(alpha).toMatchObject({
      stableVersion: '0.11.2',
      prereleaseVersion: '0.11.2-alpha.4',
    })
  })
})

describe('mock updater', () => {
  it('runs check, download and install through the real update service', async () => {
    const service = setupMock('available')

    const checked = await service.check()
    expect(checked).toMatchObject({
      status: 'available',
      version: '0.11.2',
      stableVersion: '0.11.2',
      prereleaseVersion: null,
    })
    expect(checked.downloadUrl).toContain(
      'releases/download/v0.11.2/schema-editor-v0.11.2-windows-x64-setup.exe',
    )

    await service.download('github')
    expect(service.getState()).toMatchObject({ status: 'downloaded', version: '0.11.2' })

    service.install()
    expect(service.isInstalling()).toBe(true)
  })

  it('reports no update and simulated check failures', async () => {
    const none = setupMock('none')
    expect((await none.check()).status).toBe('not-available')

    const failing = setupMock('error')
    expect((await failing.check()).status).toBe('error')
  })

  it('only offers alpha when the check opted in or the build is a prerelease', async () => {
    const stable = setupMock('available')
    const alphaCheck = await stable.check(true)
    expect(alphaCheck).toMatchObject({
      version: '0.11.2-alpha.1',
      stableVersion: '0.11.2',
      prereleaseVersion: '0.11.2-alpha.1',
    })

    const alphaConfig = readMockUpdateConfig('0.11.2-alpha.3', {
      SCHEMA_EDITOR_MOCK_UPDATE: 'available',
      SCHEMA_EDITOR_MOCK_UPDATE_DELAY_MS: '0',
    })
    if (!alphaConfig) throw new Error('mock config missing')
    const alpha = createUpdateService(
      createMockUpdater(alphaConfig, runtime.platform),
      { ...runtime, currentVersion: '0.11.2-alpha.3' },
      () => undefined,
      {
        forceSupported: true,
        metadataBaseUrl: null,
        fetchChannels: async () => mockReleaseChannels(alphaConfig),
        createCancellationToken: createMockCancellationToken,
      },
    )
    expect((await alpha.check()).version).toBe('0.11.2-alpha.4')
  })
})