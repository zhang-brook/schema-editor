import { readFileSync } from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import { autoUpdater, CancellationToken } from 'electron-updater'
import { UPDATE_METADATA_BASE_URL, type UpdateSnapshot } from 'schema-editor-bridge'
import {
  createMockCancellationToken,
  createMockUpdater,
  mockReleaseChannels,
  readMockUpdateConfig,
} from './mock-updater'
import {
  createUpdateService,
  type UpdaterAdapter,
  type UpdateService,
  type UpdateServiceOptions,
} from './update-service'

// The desktop package carries no version of its own in source; packaging
// injects the root package.json version into the manifest, so in dev
// app.getVersion() reports Electron's version instead.
function resolveCurrentVersion(): string {
  if (app.isPackaged) return app.getVersion()
  try {
    const rootPackage = JSON.parse(
      readFileSync(path.join(app.getAppPath(), '../../package.json'), 'utf8'),
    ) as { version?: string }
    return rootPackage.version ?? app.getVersion()
  } catch {
    return app.getVersion()
  }
}

function currentRuntime() {
  return {
    currentVersion: resolveCurrentVersion(),
    platform: process.platform,
    isPackaged: app.isPackaged,
    appImage: Boolean(process.env.APPIMAGE),
    // A portable exe cannot overwrite itself, so online updates are disabled there
    portable: Boolean(process.env.PORTABLE_EXECUTABLE_DIR),
  }
}

export function createDesktopUpdateService(
  onChange: (snapshot: UpdateSnapshot) => void,
): UpdateService {
  const runtime = currentRuntime()
  // Unpackaged builds report `unsupported` before any check; the mock lets the
  // whole UI/IPC/state-machine path run without a release or network access.
  const mock = runtime.isPackaged ? null : readMockUpdateConfig(runtime.currentVersion)
  if (mock) {
    console.info(`[Schema Editor] update check is mocked: ${mock.scenario}`)
    const service = createUpdateService(
      createMockUpdater(mock, runtime.platform),
      runtime,
      onChange,
      {
        forceSupported: true,
        metadataBaseUrl: null,
        fetchChannels: async () => mockReleaseChannels(mock),
        createCancellationToken: createMockCancellationToken,
      },
    )
    // 'github' skips the mirror probe, so the mock never sends real requests.
    return { ...service, download: () => service.download('github') }
  }

  const options: UpdateServiceOptions = {
    metadataBaseUrl: UPDATE_METADATA_BASE_URL,
    createCancellationToken: () => new CancellationToken(),
  }
  return createUpdateService(
    autoUpdater as unknown as UpdaterAdapter,
    runtime,
    onChange,
    options,
  )
}