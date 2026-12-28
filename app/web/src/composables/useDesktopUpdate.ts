import { computed, ref } from 'vue'
import {
  GITHUB_RELEASES_URL,
  githubReleaseTagUrl,
  type DesktopBridge,
  type UpdateChannel,
  type UpdateDownloadSource,
  type UpdateSnapshot,
} from 'schema-editor-bridge'
import { i18n } from '@/i18n'
import { useEditorStore } from '@/stores/editor'

/**
 * Online update state of the desktop shell.
 *
 * Only available in the packaged desktop app; the web version and dev mode get
 * `unsupported` from the main process, which callers use to hide the entry point.
 */
const snapshot = ref<UpdateSnapshot | null>(null)
const dialogOpen = ref(false)
const noticeVisible = ref(false)
const installing = ref(false)
const installBlocked = ref(false)
// A failed check and a failed download share the `error` status, and the
// snapshot carries no stage. Record which call produced the latest status so
// the dialog can name the right failure instead of guessing from the version.
const lastOperation = ref<'check' | 'download'>('check')

const SKIPPED_VERSION_KEY = 'schema-editor:skipped-update-version'

let subscribed = false
let autoInstall = false
let preparingChannel = false

function getBridge(): DesktopBridge | null {
  return typeof window === 'undefined' ? null : (window.schemaEditorDesktop ?? null)
}

function readSkippedVersion(): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(SKIPPED_VERSION_KEY)
  } catch {
    return null
  }
}

function writeSkippedVersion(version: string): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(SKIPPED_VERSION_KEY, version)
  } catch {
    // Storage may be unavailable; the notice simply reappears next launch.
  }
}

function notifyToast(key: string, params?: Record<string, string | number>): void {
  try {
    const t = i18n.global.t
    useEditorStore().showToast(params ? t(key, params) : t(key))
  } catch {
    // No active app store (e.g. during tests); the dialog still shows the state.
  }
}

function handleSnapshot(next: UpdateSnapshot): void {
  snapshot.value = next
  if (
    next.status === 'error' ||
    next.status === 'cancelling' ||
    (next.status === 'available' && !preparingChannel)
  ) {
    autoInstall = false
  }
  if (next.status === 'downloaded' && autoInstall) {
    autoInstall = false
    void install()
  }
}

/** Subscribes to snapshots pushed by the main process and syncs the current value once */
function subscribe(): void {
  const api = getBridge()
  if (!api || subscribed) return
  subscribed = true
  api.setUpdateHandler(handleSnapshot)
  void api
    .getUpdateStatus()
    .then((current) => {
      if (!snapshot.value) snapshot.value = current
    })
    .catch(() => undefined)
}

function isSkippedVersion(next: UpdateSnapshot | null): boolean {
  return (
    next?.status === 'available' && next.version !== null && next.version === readSkippedVersion()
  )
}

function openDialog(): void {
  subscribe()
  dialogOpen.value = true
}

function closeDialog(): void {
  dialogOpen.value = false
}

async function check(
  allowPrerelease = false,
  channel?: UpdateChannel,
  force = false,
): Promise<void> {
  subscribe()
  noticeVisible.value = false
  dialogOpen.value = true
  installBlocked.value = false
  lastOperation.value = 'check'
  const api = getBridge()
  if (!api) return
  try {
    snapshot.value = await api.checkUpdate(allowPrerelease, channel, force)
  } catch {
    notifyToast('update.checkFailed')
  }
}

async function checkSilently(): Promise<void> {
  const api = getBridge()
  if (!api) return
  subscribe()
  lastOperation.value = 'check'
  try {
    const result = await api.checkUpdate(false)
    snapshot.value = result
    if (!dialogOpen.value && !isSkippedVersion(result)) {
      noticeVisible.value = result.status === 'available'
    }
  } catch {
    // Startup checks are silent; manual checks surface failures in the dialog.
  }
}

function dismissNotice(): void {
  noticeVisible.value = false
}

function skipVersion(): void {
  noticeVisible.value = false
  const version = snapshot.value?.version
  if (version) writeSkippedVersion(version)
}

async function startUpdate(): Promise<void> {
  noticeVisible.value = false
  dialogOpen.value = true
  await download()
}

async function download(
  channel?: UpdateChannel,
  source: UpdateDownloadSource = 'auto',
): Promise<void> {
  const api = getBridge()
  if (!api || !snapshot.value) return
  if (channel) {
    const target =
      channel === 'stable' ? snapshot.value.stableVersion : snapshot.value.prereleaseVersion
    if (!target) return
    // The updater only knows the channel of its latest check, so switch the
    // check before downloading when the user picked the other channel.
    if (snapshot.value.status !== 'available' || snapshot.value.version !== target) {
      preparingChannel = true
      try {
        snapshot.value = await api.checkUpdate(
          false,
          channel,
          snapshot.value.status === 'downloaded',
        )
      } catch {
        notifyToast('update.checkFailed')
        return
      } finally {
        preparingChannel = false
      }
    }
    if (snapshot.value.status !== 'available' || snapshot.value.version !== target) {
      notifyToast('update.targetUnavailable')
      return
    }
  }
  autoInstall = true
  installBlocked.value = false
  lastOperation.value = 'download'
  try {
    await api.downloadUpdate(source)
  } catch {
    // The main process reports download failures through the update snapshots.
  }
}

async function cancel(): Promise<void> {
  autoInstall = false
  try {
    await getBridge()?.cancelUpdate()
  } catch {
    notifyToast('update.cancelFailed')
  }
}

async function install(): Promise<boolean> {
  if (installing.value) return false
  installing.value = true
  try {
    // Flush unsaved edits first so the restart cannot lose them; the leave guard
    // asks save / discard / cancel when auto-save is off.
    try {
      const store = useEditorStore()
      if (store.projectOpened && store.hasUnsavedChanges) {
        if (!(await store.confirmLeaveUnsaved())) {
          installBlocked.value = true
          autoInstall = false
          return false
        }
      }
    } catch {
      // Editor store unavailable (no project open); nothing to save.
    }
    installBlocked.value = false
    await getBridge()?.installUpdate()
    return true
  } catch {
    autoInstall = false
    notifyToast('update.installFailed')
    return false
  } finally {
    installing.value = false
  }
}

function openReleases(version?: string): void {
  const target = version ?? snapshot.value?.version
  const url = target
    ? githubReleaseTagUrl(`v${target}`)
    : (snapshot.value?.manualDownloadUrl ?? GITHUB_RELEASES_URL)
  window.open(url, '_blank', 'noopener')
}

export function useDesktopUpdate() {
  subscribe()
  const supported = computed(
    () => snapshot.value !== null && snapshot.value.status !== 'unsupported',
  )
  return {
    snapshot,
    dialogOpen,
    noticeVisible,
    installing,
    installBlocked,
    lastOperation,
    supported,
    openDialog,
    closeDialog,
    check,
    checkSilently,
    startUpdate,
    download,
    cancel,
    install,
    dismissNotice,
    skipVersion,
    openReleases,
  }
}
