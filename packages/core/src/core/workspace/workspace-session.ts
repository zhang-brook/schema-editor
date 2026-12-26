import type { CommonConfig } from '../../types/schema'
import { CURRENT_STRUCT_VERSION, ENVIRONMENTS_DIR, MIGRATIONS_DIR, OUTPUT_DIR, VERSIONS_DIR } from './layout'
import type { BrowserWorkspaceWriter } from './browser-workspace'
import { readProjectDocuments } from './project-loader'
import { SaveCoordinator, type AutoSaveOptions, type FileChange, type SaveState, type StagedChange, type WorkspaceWriter } from './save-coordinator'
import { affectedSourceChanges, fullSourceChanges, generatedFileChanges, projectOutputPaths, projectSourceFiles, type ProjectDocuments } from './project-documents'
import type { AffectedFile } from '../history/command'

export function createDefaultCommonConfig(): CommonConfig {
  return {
    struct_version: CURRENT_STRUCT_VERSION,
    default_config: {
      mysql: { database: {}, table: { mysql_engine: 'InnoDB', mysql_charset: 'utf8mb4', mysql_collation: 'utf8mb4_0900_ai_ci' } },
      postgresql: { quote_identifiers: true },
      sqlite: { quote_identifiers: true },
    },
    common_used_fields: {}, type_case: 'keep', initial_data_insert_mode: 'insert',
  }
}

export interface SessionWriter extends WorkspaceWriter {
  load(paths: readonly string[]): Promise<Map<string, string>>
  listFiles(directory: string): Promise<string[]>
  hasExternalChanges(paths: readonly string[]): Promise<boolean>
  /** Remote writer (Git): convert the saved file set into real diffs relative to the snapshot */
  previewCommit?(changes: readonly FileChange[]): StagedChange[]
  /** Remote writer (Git): commit message used for the next save */
  setCommitMessage?(message: string): void
}

export async function loadWorkspaceDocuments(writer: Pick<BrowserWorkspaceWriter, 'load' | 'listFiles'>): Promise<{ project: ProjectDocuments; files: Map<string, string> }> {
  const { project } = await readProjectDocuments(writer)
  const auxiliaryPaths: string[] = []
  for (const directory of [VERSIONS_DIR, MIGRATIONS_DIR, ENVIRONMENTS_DIR]) {
    auxiliaryPaths.push(...(await writer.listFiles(directory)).filter(path => path.slice(directory.length + 1).split('/').length === 1 && path.endsWith('.json')))
  }
  const auxiliary = await writer.load([...auxiliaryPaths, ...projectOutputPaths(project)])
  return { project, files: new Map([...projectSourceFiles(project), ...auxiliary]) }
}

export type WorkspaceSession = ReturnType<typeof createWorkspaceSession>

export function createWorkspaceSession(options: {
  writer: SessionWriter
  files: ReadonlyMap<string, string>
  project: () => ProjectDocuments
  autoSave: Partial<AutoSaveOptions>
  onStateChange: (state: SaveState) => void
}) {
  const coordinator: SaveCoordinator = new SaveCoordinator({
    writer: options.writer,
    initialFiles: options.files,
    autoSave: options.autoSave,
    onStateChange: options.onStateChange,
    // Project documents and derived files (SQL under output/) are auto-written under separate switches
    classify: path => path.startsWith(`${OUTPUT_DIR}/`) ? 'outputs' : 'docs',
    prepare: (changed, mode): FileChange[] => generatedFileChanges(options.project(), changed, coordinator.files, mode),
  })
  return {
    coordinator,
    changed(files: AffectedFile[]) {
      coordinator.update(affectedSourceChanges(options.project(), files, coordinator.files))
    },
    /** Manual save: fill in all in-memory source documents first, then write them to disk in one batch. */
    async saveAll() {
      coordinator.update(fullSourceChanges(options.project(), coordinator.files))
      await coordinator.saveAll()
    },
    /** Commit preview: pending file diffs in Git mode (other writers return an empty list) */
    previewCommitChanges(): StagedChange[] {
      if (!options.writer.previewCommit) return []
      return options.writer.previewCommit(coordinator.previewAll())
    },
    setCommitMessage(message: string) {
      options.writer.setCommitMessage?.(message)
    },
    async hasExternalChanges(paths: readonly string[]) {
      await coordinator.waitForIdle()
      return options.writer.hasExternalChanges(paths)
    },
  }
}
