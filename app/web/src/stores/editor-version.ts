import type { Ref } from 'vue'
import type { CommonConfig, Schema, InitialData } from 'schema-editor-core/types/schema'
import { newVersionId, newMigrationId, newEnvironmentId } from 'schema-editor-core/core/ids'
import { computeStructureDiff } from 'schema-editor-core/core/version/diff'
import { buildRenameLookup, buildRenameMap, suggestRenames } from 'schema-editor-core/core/version/identity'
import type { RenameSuggestion } from 'schema-editor-core/core/version/identity'
import type {
  VersionSummary,
  VersionSnapshot,
  Migration,
  MigrationDdlPreview,
  RenameEntry,
  StructureDiff,
  Environment,
} from 'schema-editor-core/core/version/types'
import { generateMigrationDdl } from 'schema-editor-core/core/version/migration-ddl'
import { CURRENT_STRUCT_VERSION, VERSIONS_DIR, MIGRATIONS_DIR, ENVIRONMENTS_DIR } from 'schema-editor-core/core/workspace/layout'
import type { FileChange } from 'schema-editor-core/core/workspace/save-coordinator'
import { buildCommonWriteData } from 'schema-editor-core/core/workspace/serialization'
import {
  decodeEnvironment,
  decodeMigration,
  decodeVersion,
  listDocuments,
  listVersionSummaries,
  readDocument,
  removeDocument,
  stageDocument,
  versionSummary,
  type VersionDocumentStore,
} from 'schema-editor-core/core/version/document-store'

export interface VersionDeps {
  getDocuments: () => {
    readonly files: ReadonlyMap<string, string>
    update(changes: readonly FileChange[]): void
  } | null
  versions: Ref<VersionSummary[]>
  migrations: Ref<Migration[]>
  environments: Ref<Environment[]>
  versionPreviewLoading: Ref<boolean>
  selectedVersionSnapshot: Ref<VersionSnapshot | null>
  commonConfig: Ref<CommonConfig | null>
  schemas: Schema[]
  initialDataMap: Map<string, InitialData>
  showToast: (msg: string) => void
  t: (key: string, options?: Record<string, unknown>) => string
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value))

export function createVersionActions(deps: VersionDeps) {
  const {
    getDocuments,
    versions,
    migrations,
    environments,
    versionPreviewLoading,
    selectedVersionSnapshot,
    commonConfig,
    schemas,
    initialDataMap,
    showToast,
    t,
  } = deps

  // Public APIs remain async for callers, but all reads/staging finish before yielding.
  // Each action captures one document session; it never resumes against another project.
  async function loadVersionsAndMigrations() {
    const documents = getDocuments()
    if (!documents) return
    versions.value = listVersionSummaries(documents)
    migrations.value = listDocuments(documents, MIGRATIONS_DIR, decodeMigration)
    environments.value = listDocuments(documents, ENVIRONMENTS_DIR, decodeEnvironment)
  }

  /** Serialize the current in-memory state into an immutable version document; it is written to disk only when saved. */
  async function createVersion(name?: string): Promise<VersionSummary | null> {
    const documents = getDocuments()
    if (!documents) return null
    try {
      const existing = listVersionSummaries(documents)
      const id = newVersionId()
      const displayName = name?.trim() || `v${existing.length + 1}.0`
      const parentId = existing.at(-1)?.id
      const snapshot = stageDocument<VersionSnapshot>(documents, VERSIONS_DIR, {
        id,
        name: displayName,
        created_at: new Date().toISOString(),
        struct_version: CURRENT_STRUCT_VERSION,
        ...(parentId ? { parent_id: parentId } : {}),
        common: buildCommonWriteData(commonConfig.value) as CommonConfig,
        schema_order: schemas.map(schema => schema.schema),
        initial_data: Object.fromEntries(initialDataMap),
        schemas,
      }, decodeVersion, true)
      versions.value = [...existing, versionSummary(snapshot)]
        .sort((a, b) => a.created_at.localeCompare(b.created_at))
      showToast(t('version.created', { name: displayName }))
      return versionSummary(snapshot)
    } catch (e) {
      console.error('[createVersion] failed:', e)
      showToast(t('toast.failedSaveChanges'))
      return null
    }
  }

  /** Only change the name of the staged snapshot, then sync the list and preview cache immediately. */
  async function renameVersion(id: string, name: string): Promise<void> {
    const documents = getDocuments()
    if (!documents) return
    const displayName = name.trim()
    if (!displayName) return
    const snapshot = readDocument(documents, VERSIONS_DIR, id, decodeVersion)
    if (!snapshot || displayName === snapshot.name) return
    try {
      snapshot.name = displayName
      const stored = stageDocument(documents, VERSIONS_DIR, snapshot, decodeVersion)
      versions.value = listVersionSummaries(documents)
      if (selectedVersionSnapshot.value?.id === id) selectedVersionSnapshot.value = stored
      showToast(t('version.renamed', { name: displayName }))
    } catch (e) {
      console.error('[renameVersion] failed:', e)
      showToast(t('toast.failedSaveChanges'))
    }
  }

  async function deleteVersionById(id: string): Promise<void> {
    const documents = getDocuments()
    if (!documents) return
    try {
      removeDocument(documents, VERSIONS_DIR, id)
      versions.value = listVersionSummaries(documents)
      if (selectedVersionSnapshot.value?.id === id) selectedVersionSnapshot.value = null
    } catch (e) {
      console.error('[deleteVersionById] failed:', e)
    }
  }

  async function getVersionSnapshot(id: string): Promise<VersionSnapshot | null> {
    const documents = getDocuments()
    return documents ? readDocument(documents, VERSIONS_DIR, id, decodeVersion) : null
  }

  async function previewVersionById(id: string): Promise<void> {
    const documents = getDocuments()
    if (!documents) return
    versionPreviewLoading.value = true
    try {
      selectedVersionSnapshot.value = readDocument(documents, VERSIONS_DIR, id, decodeVersion)
    } finally {
      versionPreviewLoading.value = false
    }
  }

  function clearVersionPreview(): void {
    selectedVersionSnapshot.value = null
  }

  /** Historical rename facts likewise come from staged documents, not from caches the caller may be editing. */
  function buildLookup(documents: VersionDocumentStore): ReturnType<typeof buildRenameLookup> {
    const entries: RenameEntry[] = listDocuments(documents, MIGRATIONS_DIR, decodeMigration)
      .flatMap(migration => migration.renames)
    return buildRenameLookup(buildRenameMap(entries).map)
  }

  function loadDiffSides(documents: VersionDocumentStore, fromId: string | null, toId: string | null, toCurrent: boolean) {
    const from = fromId === null ? null : readDocument(documents, VERSIONS_DIR, fromId, decodeVersion)
    // Only an explicitly null source means the empty structure, never an unreadable version.
    if (fromId !== null && !from) return null
    const to = toCurrent || toId === null ? null : readDocument(documents, VERSIONS_DIR, toId, decodeVersion)
    if (!toCurrent && !to) return null
    const fromRef: StructureDiff['from'] = from ? { kind: 'version', id: from.id, name: from.name } : null
    const toRef: StructureDiff['to'] = to ? { kind: 'version', id: to.id, name: to.name } : { kind: 'current' }
    return {
      fromSchemas: from?.schemas ?? null,
      toSchemas: to ? to.schemas : clone(schemas),
      toCommon: to ? to.common : clone(commonConfig.value),
      fromRef,
      toRef,
    }
  }

  /** Compare against the empty structure only when fromId is null; when toCurrent is set, the target is the current in-memory state. */
  async function computeDiff(fromId: string | null, toId: string | null, toCurrent: boolean): Promise<StructureDiff | null> {
    const documents = getDocuments()
    if (!documents) return null
    const sides = loadDiffSides(documents, fromId, toId, toCurrent)
    if (!sides) return null
    return computeStructureDiff(sides.fromSchemas, sides.toSchemas, sides.fromRef, sides.toRef, buildLookup(documents))
  }

  async function suggestRenameEntries(fromId: string | null, toId: string | null, toCurrent: boolean): Promise<RenameSuggestion[]> {
    const documents = getDocuments()
    if (!documents) return []
    const sides = loadDiffSides(documents, fromId, toId, toCurrent)
    if (!sides?.fromSchemas) return []
    return suggestRenames(sides.fromSchemas, sides.toSchemas)
  }

  // ===== Migrations =====

  async function createMigration(fromVersion: string, toVersion: string, name?: string): Promise<Migration | null> {
    const documents = getDocuments()
    if (!documents) return null
    const from = readDocument(documents, VERSIONS_DIR, fromVersion, decodeVersion)
    const to = readDocument(documents, VERSIONS_DIR, toVersion, decodeVersion)
    if (!from || !to) return null
    try {
      const now = new Date().toISOString()
      const migration = stageDocument<Migration>(documents, MIGRATIONS_DIR, {
        id: newMigrationId(),
        name: name?.trim() || `${from.name} → ${to.name}`,
        from_version: fromVersion,
        to_version: toVersion,
        renames: [],
        steps: [{ type: 'auto_diff' }],
        created_at: now,
        updated_at: now,
      }, decodeMigration, true)
      migrations.value = listDocuments(documents, MIGRATIONS_DIR, decodeMigration)
      showToast(t('migration.created', { name: migration.name }))
      return migration
    } catch (e) {
      console.error('[createMigration] failed:', e)
      showToast(t('toast.failedSaveChanges'))
      return null
    }
  }

  async function updateMigration(migration: Migration): Promise<void> {
    const documents = getDocuments()
    if (!documents) return
    try {
      stageDocument(documents, MIGRATIONS_DIR, { ...migration, updated_at: new Date().toISOString() }, decodeMigration)
      migrations.value = listDocuments(documents, MIGRATIONS_DIR, decodeMigration)
    } catch (e) {
      console.error('[updateMigration] failed:', e)
      showToast(t('toast.failedSaveChanges'))
    }
  }

  async function deleteMigrationById(id: string): Promise<void> {
    const documents = getDocuments()
    if (!documents) return
    try {
      removeDocument(documents, MIGRATIONS_DIR, id)
      migrations.value = listDocuments(documents, MIGRATIONS_DIR, decodeMigration)
    } catch (e) {
      console.error('[deleteMigrationById] failed:', e)
    }
  }

  // ===== Environments =====

  async function createEnvironment(name: string, versionId: string, note?: string): Promise<Environment | null> {
    const documents = getDocuments()
    if (!documents) return null
    const existing = listDocuments(documents, ENVIRONMENTS_DIR, decodeEnvironment)
    const displayName = name?.trim() || t('environment.defaultName', { n: existing.length + 1 })
    try {
      const now = new Date().toISOString()
      const environment = stageDocument<Environment>(documents, ENVIRONMENTS_DIR, {
        id: newEnvironmentId(),
        name: displayName,
        version_id: versionId,
        ...(note?.trim() ? { note: note.trim() } : {}),
        created_at: now,
        updated_at: now,
      }, decodeEnvironment, true)
      environments.value = listDocuments(documents, ENVIRONMENTS_DIR, decodeEnvironment)
      showToast(t('environment.created', { name: displayName }))
      return environment
    } catch (e) {
      console.error('[createEnvironment] failed:', e)
      showToast(t('toast.failedSaveChanges'))
      return null
    }
  }

  async function updateEnvironment(environment: Environment): Promise<void> {
    const documents = getDocuments()
    if (!documents) return
    try {
      const stored = stageDocument(documents, ENVIRONMENTS_DIR, { ...environment, updated_at: new Date().toISOString() }, decodeEnvironment)
      environments.value = listDocuments(documents, ENVIRONMENTS_DIR, decodeEnvironment)
      showToast(t('environment.saved', { name: stored.name }))
    } catch (e) {
      console.error('[updateEnvironment] failed:', e)
      showToast(t('toast.failedSaveChanges'))
    }
  }

  async function deleteEnvironmentById(id: string): Promise<void> {
    const documents = getDocuments()
    if (!documents) return
    try {
      removeDocument(documents, ENVIRONMENTS_DIR, id)
      environments.value = listDocuments(documents, ENVIRONMENTS_DIR, decodeEnvironment)
    } catch (e) {
      console.error('[deleteEnvironmentById] failed:', e)
    }
  }

  /** Both versions and the target common come from the same staged session and do not depend on the current workspace config. */
  async function previewMigrationDdl(migration: Migration): Promise<MigrationDdlPreview | null> {
    const documents = getDocuments()
    if (!documents) return null
    const sides = loadDiffSides(documents, migration.from_version, migration.to_version, false)
    if (!sides) return null
    const diff = computeStructureDiff(sides.fromSchemas, sides.toSchemas, sides.fromRef, sides.toRef, buildLookup(documents))
    return generateMigrationDdl(clone(migration), diff, sides.toSchemas, sides.toCommon)
  }

  return {
    loadVersionsAndMigrations,
    createVersion,
    renameVersion,
    deleteVersionById,
    getVersionSnapshot,
    previewVersionById,
    clearVersionPreview,
    computeDiff,
    suggestRenameEntries,
    createMigration,
    updateMigration,
    deleteMigrationById,
    previewMigrationDdl,
    createEnvironment,
    updateEnvironment,
    deleteEnvironmentById,
  }
}
