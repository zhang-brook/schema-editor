/**
 * Bridge protocol between the desktop shell and the renderer process: IPC channel names and request/response payloads (shared by the main process, preload and renderer).
 *
 * The renderer accesses the bridge via `window.schemaEditorDesktop` to emulate
 * File System Access API handle semantics; the main process provides filesystem primitives, native dialogs and online updates.
 */

/** IPC channel names */
export const DESKTOP_CHANNELS = {
  pickDirectory: 'desktop:pick-directory',
  listRecentFolders: 'desktop:list-recent-folders',
  openRecentFolder: 'desktop:open-recent-folder',
  removeRecentFolder: 'desktop:remove-recent-folder',
  readDir: 'desktop:read-dir',
  statKind: 'desktop:stat-kind',
  ensureDir: 'desktop:ensure-dir',
  readText: 'desktop:read-text',
  writeText: 'desktop:write-text',
  remove: 'desktop:remove',
  watchStart: 'desktop:watch-start',
  watchStop: 'desktop:watch-stop',
  watchEvent: 'desktop:watch-event',
  checkUpdate: 'desktop:check-update',
  downloadUpdate: 'desktop:download-update',
  cancelUpdate: 'desktop:cancel-update',
  getUpdateStatus: 'desktop:get-update-status',
  installUpdate: 'desktop:install-update',
  updateStatus: 'desktop:update-status',
  getTitleBarModePreference: 'desktop:get-title-bar-mode-preference',
  setTitleBarMode: 'desktop:set-title-bar-mode',
  setTitleBarOverlay: 'desktop:set-title-bar-overlay',
  relaunch: 'desktop:relaunch',
} as const

/** Window chrome mode: `integrated` draws the caption buttons into the app menu bar, `native` keeps the OS frame */
export type DesktopTitleBarMode = 'integrated' | 'native'

/** Startup argument carrying the applied title bar mode, so the renderer can lay out before any IPC round-trip */
export const DESKTOP_TITLE_BAR_ARG = '--schema-editor-title-bar='

/** Entry kind (aligned with FileSystemHandle.kind) */
export type DesktopEntryKind = 'file' | 'directory'

/** Normalized filesystem error codes */
export type DesktopFsErrorCode = 'ENOENT' | 'EISDIR' | 'ENOTEMPTY' | 'EPERM' | 'EACCES' | 'UNKNOWN'

export type DesktopFsResult<T> = { ok: true; value: T } | { ok: false; code: DesktopFsErrorCode }

export interface DesktopDirEntry {
  name: string
  kind: DesktopEntryKind
}

export interface DesktopWatchEvent {
  id: number
  /** Path relative to the watched directory, always separated by '/' */
  relativePath: string
}

export * from './update'
import type { UpdateChannel, UpdateDownloadSource, UpdateSnapshot } from './update'

/** Bridge object exposed to the renderer */
export interface DesktopBridge {
  /** Title bar mode the current process was started with */
  readonly titleBarMode: DesktopTitleBarMode
  /** Host platform, used to reserve space for the caption controls */
  readonly platform: string
  /** Opens the native directory picker; returns null when cancelled */
  pickDirectory(): Promise<string | null>
  /** Recently opened project folders, newest first */
  listRecentFolders(): Promise<string[]>
  /** Opens a folder from the recent list; returns null when the directory no longer exists */
  openRecentFolder(path: string): Promise<string | null>
  /** Removes a folder from the recent list and returns the updated list */
  removeRecentFolder(path: string): Promise<string[]>
  readDir(path: string): Promise<DesktopFsResult<DesktopDirEntry[]>>
  /** value is null when the path does not exist */
  statKind(path: string): Promise<DesktopFsResult<DesktopEntryKind | null>>
  ensureDir(path: string): Promise<DesktopFsResult<null>>
  readText(path: string): Promise<DesktopFsResult<string>>
  writeText(path: string, content: string): Promise<DesktopFsResult<null>>
  remove(path: string, recursive: boolean): Promise<DesktopFsResult<null>>
  /** Starts watching a directory (recursively) and returns the watch id */
  watchStart(path: string): Promise<DesktopFsResult<number>>
  watchStop(id: number): Promise<DesktopFsResult<null>>
  /** Registers the single event callback; events come from all active watches */
  setWatchHandler(handler: (event: DesktopWatchEvent) => void): void
  /** Reads the current update snapshot without triggering a network check */
  getUpdateStatus(): Promise<UpdateSnapshot>
  /**
   * Runs one update check. `allowPrerelease` includes alpha releases, `channel`
   * picks a specific release line, and `force` re-checks even after a download.
   * The download itself starts only through downloadUpdate.
   */
  checkUpdate(allowPrerelease?: boolean, channel?: UpdateChannel, force?: boolean): Promise<UpdateSnapshot>
  /** Downloads the installer found by the last check; source picks GitHub, a mirror, or auto fallback */
  downloadUpdate(source?: UpdateDownloadSource): Promise<void>
  /** Cancels an in-flight download and returns to the available state */
  cancelUpdate(): Promise<void>
  /** Restarts and installs the downloaded update; throws when the download has not finished */
  installUpdate(): Promise<void>
  /** Registers the single update snapshot callback */
  setUpdateHandler(handler: (status: UpdateSnapshot) => void): void
  /** Saved title bar mode for the next launch; may differ from the applied mode until the app is relaunched */
  getTitleBarModePreference(): Promise<DesktopTitleBarMode>
  /** Persists the title bar mode for the next launch; the current window keeps its chrome until relaunch */
  setTitleBarMode(mode: DesktopTitleBarMode): Promise<void>
  /** Recolors the Windows/Linux caption button overlay to match the app theme */
  setTitleBarOverlay(color: string, symbolColor: string): Promise<void>
  /** Relaunches the app so a changed title bar mode takes effect */
  relaunch(): Promise<void>
}
