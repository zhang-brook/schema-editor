<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { useEditorStore } from '@/stores/editor'
import type {
  Migration,
  MigrationStep,
  MigrationDdlPreview,
} from 'schema-editor-core/core/version/types'
import { generateSchemaMySQL } from 'schema-editor-core/utils/sql-generator/mysql'
import { generateSchemaPostgreSQL } from 'schema-editor-core/utils/sql-generator/postgresql'
import { generateSchemaSQLite } from 'schema-editor-core/utils/sql-generator/sqlite'
import { confirmDialog } from '@/composables/useConfirm'
import { useEnabledDialect } from '@/composables/useEnabledDialect'
import PageTabs from '@/components/ui/PageTabs.vue'
import AppSelect from '@/components/ui/AppSelect.vue'
import SegmentedSwitch from '@/components/ui/SegmentedSwitch.vue'
import VersionTimeline from './VersionTimeline.vue'
import RenameAlignPanel from './RenameAlignPanel.vue'
import EnvironmentPanel from './EnvironmentPanel.vue'
import type { EnvMigrationStatus, RenameEntry } from 'schema-editor-core/core/version/types'
import type { RenameSuggestion } from 'schema-editor-core/core/version/identity'
import { canDeleteVersion } from 'schema-editor-core/core/version/guards'

const store = useEditorStore()
const { t } = useI18n()

// ===== Version management (logic migrated from VersionMigrationModal, modal shell removed) =====
const versionTab = ref<'version' | 'migration' | 'environment'>('version')
const newVersionName = ref('')

/**
 * Display order of the left-hand version list: newest → oldest.
 * Only the UI presentation order is reversed; the underlying store.versions order
 * (ascending by time) is unchanged, so the newest version sits at the top
 * and the user does not need to scroll to the bottom of the list.
 */
const displayVersions = computed(() => [...store.versions].reverse())

const versionTabOptions = computed(() => [
  { value: 'version' as const, label: t('version.title') },
  { value: 'migration' as const, label: t('migration.title') },
  { value: 'environment' as const, label: t('environment.title') },
])

async function onCreateVersion() {
  await store.createVersion(newVersionName.value)
  newVersionName.value = ''
}

async function onDeleteVersion(id: string, name: string) {
  if (!versionDeletable(id)) return
  if (!(await confirmDialog({ title: t('confirm.title'), message: t('version.deleteConfirm', { name }), confirmText: t('confirm.ok'), cancelText: t('confirm.cancel') }))) return
  await store.deleteVersionById(id)
}

// ===== Version deletion protection =====

/** Whether the version can be deleted (not referenced by migrations or environments) */
function versionDeletable(id: string): boolean {
  return canDeleteVersion(id, store.migrations, store.environments).ok
}

/** Reason text shown in the tooltip when deletion is not allowed */
function versionDeleteTooltip(id: string): string {
  const { ok, reasons } = canDeleteVersion(id, store.migrations, store.environments)
  if (ok) return t('version.delete')
  const lines = reasons.map(r =>
    r.type === 'migration'
      ? t('version.deleteBlockedByMigration', {
          name: r.name,
          role: r.role === 'from' ? t('migration.from') : t('migration.to'),
        })
      : t('version.deleteBlockedByEnvironment', { name: r.name }),
  )
  return `${t('version.cannotDelete')}\n${lines.join('\n')}`
}

// ===== Version rename (inline editing in the list) =====
const editingId = ref<string | null>(null)
const editingName = ref('')

function startRename(b: { id: string; name: string }) {
  editingId.value = b.id
  editingName.value = b.name
}

function commitRename(id: string) {
  if (editingId.value !== id) return
  const name = editingName.value
  editingId.value = null
  void store.renameVersion(id, name)
}

function cancelRename() {
  editingId.value = null
}

const vFocus = {
  mounted: (el: Element) => (el as HTMLInputElement).focus(),
}

const selectedMigrationId = ref<string | null>(null)
// true => the right side is in "new migration draft" mode; false => nothing is selected
const isDrafting = ref(false)
const draftFrom = ref('')
const draftTo = ref('')
const editingMigration = ref<Migration | null>(null)

const versionOptions = computed(() =>
  store.versions.map(v => ({ value: v.id, label: v.name })),
)
const preview = ref<MigrationDdlPreview | null>(null)
// Migration preview: only show enabled dialects
const { enabledDialects, dialectOptions, activeDialect: previewDialect } = useEnabledDialect()

const canCreateMigration = computed(
  () =>
    draftFrom.value &&
    draftTo.value &&
    draftFrom.value !== draftTo.value &&
    store.versions.length >= 2,
)

/** Get the version name by id (used as the list item subtitle) */
function versionName(id: string): string {
  return store.versions.find(b => b.id === id)?.name ?? id
}

async function selectMigration(m: Migration) {
  isDrafting.value = false
  editingMigration.value = JSON.parse(JSON.stringify(m))
  selectedMigrationId.value = m.id
  draftFrom.value = m.from_version
  draftTo.value = m.to_version
  await refreshPreview()
  await loadRenameSuggestions()
}

// ===== Identity alignment =====
const renameSuggestions = ref<RenameSuggestion[]>([])
const renameLoading = ref(false)

/** Load rename candidates between two versions (auto-inferred, effective only after user confirmation) */
async function loadRenameSuggestions() {
  const m = editingMigration.value
  if (!m || !m.from_version || !m.to_version || m.from_version === m.to_version) {
    renameSuggestions.value = []
    return
  }
  renameLoading.value = true
  try {
    renameSuggestions.value = await store.suggestRenameEntries(m.from_version, m.to_version, false)
  } catch (e) {
    console.error('[loadRenameSuggestions] failed:', e)
    renameSuggestions.value = []
  } finally {
    renameLoading.value = false
  }
}

/** Confirm a rename: write it into the migration's renames and persist immediately */
async function onConfirmRename(entry: RenameEntry) {
  const m = editingMigration.value
  if (!m) return
  const renames = m.renames ?? (m.renames = [])
  const idx = renames.findIndex(r => r.from === entry.from && r.kind === entry.kind)
  if (idx >= 0) renames[idx] = entry
  else renames.push(entry)
  await store.updateMigration(m)
}

/** Remove a confirmed rename */
async function onRemoveRename(from: string) {
  const m = editingMigration.value
  if (!m) return
  m.renames = (m.renames ?? []).filter(r => r.from !== from)
  await store.updateMigration(m)
}

// ===== Execution status per environment =====

/** Get an environment's execution status for this migration (defaults to not executed) */
function envStatus(envId: string): EnvMigrationStatus {
  return editingMigration.value?.env_status?.[envId] ?? { executed: false }
}

/** Checkbox change (templates cannot use type assertions, so the value is read here) */
function onEnvExecutedToggle(envId: string, event: Event) {
  onToggleEnvExecuted(envId, (event.target as HTMLInputElement).checked)
}

/** Toggle an environment's execution status and persist immediately */
async function onToggleEnvExecuted(envId: string, executed: boolean) {
  const m = editingMigration.value
  if (!m) return
  const status: EnvMigrationStatus = { ...envStatus(envId), executed }
  status.executed_at = executed ? new Date().toISOString() : undefined
  m.env_status = { ...m.env_status, [envId]: status }
  await store.updateMigration(m)
}

/** Note input change (templates cannot use type assertions, so the value is read here) */
function onEnvNoteInput(envId: string, event: Event) {
  onEnvNoteChange(envId, (event.target as HTMLInputElement).value)
}

/** Update the environment-specific note */
async function onEnvNoteChange(envId: string, note: string) {
  const m = editingMigration.value
  if (!m) return
  const status: EnvMigrationStatus = { ...envStatus(envId), note }
  m.env_status = { ...m.env_status, [envId]: status }
  await store.updateMigration(m)
}

/** Migration source/target version changed: refresh preview and rename candidates */
async function onMigrationVersionChange() {
  if (!editingMigration.value) return
  draftFrom.value = editingMigration.value.from_version
  draftTo.value = editingMigration.value.to_version
  await refreshPreview()
  await loadRenameSuggestions()
}

/** Enter "new migration draft" mode: clear the selection and default from/to to the first and last versions */
function startNewMigration() {
  isDrafting.value = true
  editingMigration.value = null
  selectedMigrationId.value = null
  draftFrom.value = store.versions[0]?.id ?? ''
  draftTo.value = store.versions[store.versions.length - 1]?.id ?? ''
  preview.value = null
  renameSuggestions.value = []
}

/** Click a migration gap on the timeline: switch to the migration tab and prefill from/to for quick creation */
function onCreateMigrationForGap(from: string, to: string) {
  versionTab.value = 'migration'
  isDrafting.value = true
  editingMigration.value = null
  selectedMigrationId.value = null
  preview.value = null
  draftFrom.value = from
  draftTo.value = to
}

/** Click a line with an existing migration on the timeline: switch to the migration tab and select that migration */
async function onViewMigration(id: string) {
  const m = store.migrations.find(x => x.id === id)
  if (!m) return
  versionTab.value = 'migration'
  await selectMigration(m)
}

/** Cancel the draft and return to the "nothing selected" empty state */
function cancelDraft() {
  isDrafting.value = false
  editingMigration.value = null
  selectedMigrationId.value = null
  preview.value = null
  renameSuggestions.value = []
}

async function onCreateMigration() {
  if (!canCreateMigration.value) return
  const m = await store.createMigration(draftFrom.value, draftTo.value)
  if (m) await selectMigration(m)
}

function addStep(type: MigrationStep['type']) {
  if (!editingMigration.value) return
  const step: MigrationStep = buildEmptyStep(type)
  editingMigration.value.steps.push(step)
}

function buildEmptyStep(type: MigrationStep['type']): MigrationStep {
  switch (type) {
    case 'auto_diff':
      return { type: 'auto_diff' }
    case 'clear_column':
      return { type: 'clear_column', schema: '', table: '', column: '' }
    case 'sql_transform':
      return { type: 'sql_transform', mysql: '', postgresql: '', sqlite: '' }
    case 'custom_sql':
      return { type: 'custom_sql', mysql: '', postgresql: '', sqlite: '' }
  }
}

function removeStep(idx: number) {
  editingMigration.value?.steps.splice(idx, 1)
}

async function onSaveMigration() {
  if (!editingMigration.value) return
  await store.updateMigration(editingMigration.value)
  await refreshPreview()
}

async function refreshPreview() {
  if (!editingMigration.value) {
    preview.value = null
    return
  }
  preview.value = await store.previewMigrationDdl(editingMigration.value)
}

async function onDeleteMigration(id: string, name: string) {
  if (!(await confirmDialog({ title: t('confirm.title'), message: t('migration.deleteConfirm', { name }), confirmText: t('confirm.ok'), cancelText: t('confirm.cancel') }))) return
  await store.deleteMigrationById(id)
  if (selectedMigrationId.value === id) cancelDraft()
}

function previewText(): string {
  if (!preview.value) return ''
  return preview.value[previewDialect.value]
}

// ===== Version preview =====
const previewVersionId = ref<string | null>(null)
const { activeDialect: previewSqlDialect } = useEnabledDialect()

async function onPreviewVersion(id: string) {
  previewVersionId.value = id
  await store.previewVersionById(id)
}

function onCloseVersionPreview() {
  previewVersionId.value = null
  store.clearVersionPreview()
}

/** Generate SQL from the version snapshot */
const versionSqlPreview = computed(() => {
  const snap = store.selectedVersionSnapshot
  if (!snap) return { mysql: '', postgresql: '', sqlite: '' }
  const common = snap.common
  const schemas = snap.schemas
  if (!schemas || schemas.length === 0) return { mysql: '', postgresql: '', sqlite: '' }

  let mysql = ''
  let postgresql = ''
  let sqlite = ''
  for (const schema of schemas) {
    mysql += generateSchemaMySQL(schema, common)
    mysql += '\n\n\n'
    postgresql += generateSchemaPostgreSQL(schema, common)
    postgresql += '\n\n'
    sqlite += generateSchemaSQLite(schema, common)
    sqlite += '\n\n'
  }
  return { mysql: mysql.trimEnd(), postgresql: postgresql.trimEnd(), sqlite: sqlite.trimEnd() }
})

const versionSqlText = computed(() => {
  return versionSqlPreview.value[previewSqlDialect.value]
})

/** Count total tables/fields/indexes in the snapshot */
const versionSnapshotStats = computed(() => {
  const snap = store.selectedVersionSnapshot
  if (!snap) return { schemas: 0, tables: 0, fields: 0, indexes: 0 }
  let tables = 0, fields = 0, indexes = 0
  for (const s of snap.schemas) {
    tables += s.tables.length
    for (const t of s.tables) {
      fields += t.fields.length
      indexes += t.indexes.length
    }
  }
  return { schemas: snap.schemas.length, tables, fields, indexes }
})

/** Summary of the current version (used as the panel header title) */
const previewVersionSummary = computed(() => {
  if (!previewVersionId.value) return null
  return store.versions.find(b => b.id === previewVersionId.value) ?? null
})

// Reset the migration editor state when entering the version management page (stay in the unselected empty state to avoid confusion with creating a new one)
onMounted(() => {
  versionTab.value = 'version'
  cancelDraft()
})
</script>

<template>
  <!-- Version management -->
  <div class="ps-version">
    <div class="ps-version-tabs">
      <PageTabs v-model="versionTab" :options="versionTabOptions" />
    </div>

    <!-- Versions -->
    <div v-if="versionTab === 'version'" class="ps-version-tab">
      <VersionTimeline :active-id="previewVersionId" @select="onPreviewVersion"
        @create-migration="onCreateMigrationForGap" @view-migration="onViewMigration" />

      <div class="ps-version-body ps-version-root">
      <!-- Left: version list -->
      <div class="ps-version-list">
        <div class="ps-create-row">
          <input v-model="newVersionName" class="ps-input" :placeholder="$t('version.namePlaceholder')" />
          <button class="btn btn-primary" @click="onCreateVersion">{{ $t('version.create') }}</button>
        </div>
        <div v-if="store.versions.length === 0" class="ps-empty-sm">{{ $t('version.empty') }}</div>
        <ul v-else class="ps-list">
          <li v-for="b in displayVersions" :key="b.id" class="ps-list-item"
            :class="{ active: previewVersionId === b.id }">
            <template v-if="editingId === b.id">
              <input class="ps-rename-input" v-model="editingName" v-focus
                @click.stop @keyup.enter="commitRename(b.id)" @keyup.esc="cancelRename"
                @blur="commitRename(b.id)" />
            </template>
            <template v-else>
              <div class="ps-list-info" @click="onPreviewVersion(b.id)">
                <span class="ps-list-name">{{ b.name }}</span>
                <span class="ps-list-meta">{{ b.created_at }}</span>
              </div>
              <div class="ps-list-actions">
                <button class="btn btn-sm btn-ghost" :title="t('version.rename')" @click.stop="startRename(b)">✎</button>
                <button class="btn btn-danger-sm" :disabled="!versionDeletable(b.id)"
                  :title="versionDeleteTooltip(b.id)" @click.stop="onDeleteVersion(b.id, b.name)">
                  {{ $t('version.delete') }}
                </button>
              </div>
            </template>
          </li>
        </ul>
      </div>

      <!-- Right: version preview panel -->
      <div class="ps-version-preview">
        <!-- No version selected -->
        <div v-if="!previewVersionId" class="ps-version-empty">
          {{ $t('version.previewEmpty') }}
        </div>

        <!-- Loading -->
        <div v-else-if="store.versionPreviewLoading" class="ps-version-empty">
          {{ $t('app.loadingOpenProject') }}
        </div>

        <!-- Failed to load snapshot -->
        <div v-else-if="previewVersionId && !store.selectedVersionSnapshot" class="ps-version-empty">
          {{ $t('version.previewLoadFailed') }}
        </div>

        <!-- Preview panel content -->
        <template v-else-if="store.selectedVersionSnapshot">
          <div class="ps-bp-header">
            <div>
              <span class="ps-bp-name">{{ previewVersionSummary?.name ?? store.selectedVersionSnapshot.name }}</span>
              <span class="ps-bp-meta">{{ previewVersionSummary?.created_at ?? store.selectedVersionSnapshot.created_at }}</span>
            </div>
            <button class="btn btn-sm" @click="onCloseVersionPreview">{{ $t('version.previewClose') }}</button>
          </div>

          <div class="ps-bp-stats">
            <span>{{ $t('version.previewSchemas', { n: versionSnapshotStats.schemas }) }}</span>
            <span>·</span>
            <span>{{ $t('version.previewTables', { n: versionSnapshotStats.tables }) }}</span>
            <span>·</span>
            <span>{{ $t('version.previewFields', { n: versionSnapshotStats.fields }) }}</span>
            <span>·</span>
            <span>{{ $t('version.previewIndexes', { n: versionSnapshotStats.indexes }) }}</span>
            <span>·</span>
            <span>{{ $t('version.previewStructVersion') }}: {{ store.selectedVersionSnapshot.struct_version }}</span>
          </div>

          <!-- Structure tree -->
          <div class="ps-bp-tree">
            <template v-if="store.selectedVersionSnapshot.schemas.length === 0">
              <div class="ps-empty-sm">{{ $t('version.previewNoSchemas') }}</div>
            </template>
            <div v-for="(schema, si) in store.selectedVersionSnapshot.schemas" :key="si" class="ps-bp-schema">
              <details open>
                <summary class="ps-bp-schema-name">{{ schema.schema }}</summary>
                <div v-for="(table, ti) in schema.tables" :key="ti" class="ps-bp-table">
                  <details>
                    <summary class="ps-bp-table-name">{{ table.name }} <span class="ps-bp-table-comment">{{ table.comment }}</span></summary>
                    <!-- Fields -->
                    <div class="ps-bp-fields">
                      <div class="ps-bp-field-head">
                        <span class="ps-bp-col ps-bp-col-name">{{ $t('fieldTable.fieldName') }}</span>
                        <span class="ps-bp-col ps-bp-col-type">{{ $t('fieldTable.type') }}</span>
                        <span class="ps-bp-col ps-bp-col-len">{{ $t('fieldTable.length') }}/{{ $t('fieldTable.scale') }}</span>
                        <span class="ps-bp-col ps-bp-col-nn">{{ $t('fieldTable.nn') }}</span>
                        <span class="ps-bp-col ps-bp-col-pk">{{ $t('fieldTable.pk') }}</span>
                        <span class="ps-bp-col ps-bp-col-def">{{ $t('fieldTable.default') }}</span>
                        <span class="ps-bp-col ps-bp-col-comment">{{ $t('fieldTable.comment') }}</span>
                      </div>
                      <div v-for="(field, fi) in table.fields" :key="fi" class="ps-bp-field-row">
                        <span class="ps-bp-col ps-bp-col-name">{{ field.field_name }}</span>
                        <span class="ps-bp-col ps-bp-col-type">{{ field.field_type || '-' }}</span>
                        <span class="ps-bp-col ps-bp-col-len">{{ field.field_length ?? '-' }}{{ field.field_scale != null ? ',' + field.field_scale : '' }}</span>
                        <span class="ps-bp-col ps-bp-col-nn">{{ field.not_null ? '✓' : '' }}</span>
                        <span class="ps-bp-col ps-bp-col-pk">{{ field.primary_key ? '✓' : '' }}</span>
                        <span class="ps-bp-col ps-bp-col-def">{{ field.default ?? '-' }}</span>
                        <span class="ps-bp-col ps-bp-col-comment">{{ field.comment || '-' }}</span>
                      </div>
                    </div>
                    <!-- Indexes -->
                    <div v-if="table.indexes.length > 0" class="ps-bp-indexes">
                      <div class="ps-bp-index-title">{{ $t('indexTable.indexes') }} ({{ table.indexes.length }})</div>
                      <div v-for="(idx, ii) in table.indexes" :key="ii" class="ps-bp-index-row">
                        <span class="ps-bp-index-name">{{ idx.name || '-' }}</span>
                        <span class="ps-bp-index-type">{{ idx.type }}</span>
                        <span class="ps-bp-index-cols">({{ idx.columns.map(c => c.name).join(', ') }})</span>
                      </div>
                    </div>
                  </details>
                </div>
              </details>
            </div>
          </div>

          <!-- SQL preview -->
          <div class="ps-bp-sql-section">
            <div class="ps-bp-sql-header">
              <span>{{ $t('version.previewSqlTitle') }}</span>
              <SegmentedSwitch v-model="previewSqlDialect" :options="dialectOptions" />
            </div>
            <pre class="ps-code">{{ versionSqlText || $t('version.previewNoSchemas') }}</pre>
          </div>
        </template>
      </div>
      </div>
    </div>

    <!-- Migrations -->
    <div v-else-if="versionTab === 'migration'" class="ps-version-body ps-mig">
      <div class="ps-mig-list">
        <button class="btn btn-primary btn-block" @click="startNewMigration">+ {{ $t('migration.create') }}</button>
        <div v-if="store.migrations.length === 0" class="ps-empty-sm">{{ $t('migration.empty') }}</div>
        <ul class="ps-list">
          <li v-for="m in store.migrations" :key="m.id" class="ps-list-item"
            :class="{ active: selectedMigrationId === m.id }" @click="selectMigration(m)">
            <div class="ps-list-info">
              <span class="ps-list-name">{{ m.name }}</span>
              <span class="ps-list-meta">{{ $t('migration.from') }}: {{ versionName(m.from_version) }} → {{ $t('migration.to') }}: {{ versionName(m.to_version) }}</span>
            </div>
          </li>
        </ul>
      </div>

      <!-- Nothing selected: guidance -->
      <div v-if="!isDrafting && !editingMigration" class="ps-mig-editor ps-mig-guide">
        <div class="ps-guide-card">
          <div class="ps-guide-icon">⇄</div>
          <h3>{{ $t('migration.guideTitle') }}</h3>
          <p>{{ $t('migration.guideDesc') }}</p>
          <ol class="ps-guide-steps">
            <li>{{ $t('migration.guideStep1') }}</li>
            <li>{{ $t('migration.guideStep2') }}</li>
            <li>{{ $t('migration.guideStep3') }}</li>
          </ol>
          <button class="btn btn-primary" @click="startNewMigration">+ {{ $t('migration.create') }}</button>
        </div>
      </div>

      <!-- New migration draft -->
      <div v-else-if="isDrafting && !editingMigration" class="ps-mig-editor">
        <div class="ps-mig-titlebar">
          <span class="ps-mig-title">{{ $t('migration.newTitle') }}</span>
          <button class="btn btn-sm btn-ghost" @click="cancelDraft">{{ $t('migration.cancel') }}</button>
        </div>

        <div class="ps-mig-pick ps-mig-pick-form">
          <div class="ps-pick-field">
            <span class="ps-pick-label">{{ $t('migration.from') }}</span>
            <AppSelect v-model="draftFrom" class="ps-mig-select" :options="versionOptions" />
          </div>
          <span class="ps-pick-arrow">→</span>
          <div class="ps-pick-field">
            <span class="ps-pick-label">{{ $t('migration.to') }}</span>
            <AppSelect v-model="draftTo" class="ps-mig-select" :options="versionOptions" />
          </div>
          <button class="btn btn-primary ps-pick-create"
            :disabled="!canCreateMigration" @click="onCreateMigration">{{
            $t('migration.create') }}</button>
        </div>

        <div v-if="store.versions.length < 2" class="ps-mig-warn">
          {{ $t('migration.needTwoBaselines') }}
        </div>
        <div v-else-if="draftFrom === draftTo" class="ps-mig-warn">
          {{ $t('migration.sameBaseline') }}
        </div>
      </div>

      <!-- Edit an existing migration -->
      <div v-else-if="editingMigration" class="ps-mig-editor">
        <div class="ps-mig-titlebar">
          <span class="ps-mig-title">{{ $t('migration.editTitle', { name: editingMigration.name }) }}</span>
        </div>

        <div class="ps-mig-pick ps-mig-pick-form">
          <div class="ps-pick-field">
            <span class="ps-pick-label">{{ $t('migration.from') }}</span>
            <AppSelect
              v-model="editingMigration.from_version"
              class="ps-mig-select"
              :options="versionOptions"
              @update:model-value="onMigrationVersionChange"
            />
          </div>
          <span class="ps-pick-arrow">→</span>
          <div class="ps-pick-field">
            <span class="ps-pick-label">{{ $t('migration.to') }}</span>
            <AppSelect
              v-model="editingMigration.to_version"
              class="ps-mig-select"
              :options="versionOptions"
              @update:model-value="onMigrationVersionChange"
            />
          </div>
        </div>

        <RenameAlignPanel :suggestions="renameSuggestions" :confirmed="editingMigration.renames ?? []"
          :loading="renameLoading" @confirm="onConfirmRename" @remove="onRemoveRename" />

        <div class="ps-steps">
          <div class="ps-steps-head">
            <span>{{ $t('migration.steps') }}</span>
            <div class="ps-step-add">
              <button class="btn btn-sm" @click="addStep('auto_diff')">{{ $t('migration.stepAutoDiff') }}</button>
              <button class="btn btn-sm" @click="addStep('clear_column')">{{ $t('migration.stepClearColumn')
                }}</button>
              <button class="btn btn-sm" @click="addStep('sql_transform')">{{ $t('migration.stepSqlTransform')
                }}</button>
              <button class="btn btn-sm" @click="addStep('custom_sql')">{{ $t('migration.stepCustomSql') }}</button>
            </div>
          </div>

          <div v-if="editingMigration.steps.length === 0" class="ps-empty-sm ps-steps-empty">
            {{ $t('migration.noSteps') }}
          </div>

          <div v-for="(step, idx) in editingMigration.steps" :key="idx" class="ps-step">
            <div class="ps-step-head">
              <span class="ps-step-type">{{ $t('migration.stepType') }}: {{ step.type }}</span>
              <button class="btn btn-danger-sm" @click="removeStep(idx)">×</button>
            </div>
            <template v-if="step.type === 'clear_column'">
              <div class="ps-step-fields">
                <input v-model="step.schema" :placeholder="$t('migration.schema')" />
                <input v-model="step.table" :placeholder="$t('migration.table')" />
                <input v-model="step.column" :placeholder="$t('migration.column')" />
              </div>
            </template>
            <template v-else-if="step.type === 'sql_transform'">
              <textarea v-model="step.mysql" :placeholder="$t('migration.mysqlSql')" rows="3"></textarea>
              <textarea v-model="step.postgresql" :placeholder="$t('migration.postgresqlSql')" rows="3"></textarea>
              <textarea v-model="step.sqlite" :placeholder="$t('migration.sqliteSql')" rows="3"></textarea>
            </template>
            <template v-else-if="step.type === 'custom_sql'">
              <textarea v-if="enabledDialects.includes('mysql')" v-model="step.mysql"
                :placeholder="$t('migration.mysqlSql')" rows="3"></textarea>
              <textarea v-if="enabledDialects.includes('postgresql')" v-model="step.postgresql"
                :placeholder="$t('migration.postgresqlSql')" rows="3"></textarea>
              <textarea v-if="enabledDialects.includes('sqlite')" v-model="step.sqlite"
                :placeholder="$t('migration.sqliteSql')" rows="3"></textarea>
            </template>
            <template v-else>
              <div class="ps-step-hint">auto diff ({{ editingMigration.from_version }} → {{
                editingMigration.to_version }})</div>
            </template>
          </div>
        </div>

        <div class="ps-preview">
          <div class="ps-preview-head">
            <span>{{ $t('migration.preview') }}</span>
            <SegmentedSwitch v-model="previewDialect" :options="dialectOptions" />
            <button class="btn btn-sm" @click="onSaveMigration">{{ $t('migration.save') }}</button>
          </div>
          <pre class="ps-code">{{ previewText() || $t('version.noChange') }}</pre>
        </div>

        <div v-if="store.environments.length > 0" class="ps-env-status">
          <div class="ps-env-status-head">{{ $t('migration.envStatus') }}</div>
          <div v-for="env in store.environments" :key="env.id" class="ps-env-status-item">
            <label class="ps-env-check">
              <input type="checkbox" class="checkbox" :checked="envStatus(env.id).executed"
                @change="onEnvExecutedToggle(env.id, $event)" />
              <span class="ps-env-name">{{ env.name }}</span>
            </label>
            <input class="ps-input" :value="envStatus(env.id).note ?? ''"
              :placeholder="$t('migration.envNotePlaceholder')"
              @change="onEnvNoteInput(env.id, $event)" />
            <span v-if="envStatus(env.id).executed_at" class="ps-env-time">
              {{ envStatus(env.id).executed_at }}
            </span>
          </div>
        </div>

        <button class="btn btn-danger-sm ps-del"
          @click="onDeleteMigration(editingMigration.id, editingMigration.name)">{{
            $t('migration.delete') }}</button>
      </div>
    </div>

    <!-- Environments -->
    <EnvironmentPanel v-else />
  </div>
</template>

<style scoped>
/* Version management */
.ps-version {
  display: flex;
  flex: 1;
  flex-direction: column;
  width: 100%;
  min-width: 0;
  min-height: 100%;
  box-sizing: border-box;
}

.ps-version-tabs {
  padding: 12px 16px 0;
}

/* The shared tab's own bottom margin is redundant here (the content area already has padding) */
.ps-version-tabs .page-tabs {
  margin-bottom: 0;
}

/* Execution status per environment */
.ps-env-status {
  margin-top: 12px;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--surface-2);
}

.ps-env-status-head {
  margin-bottom: 6px;
  font-size: 13px;
  font-weight: 600;
}

.ps-env-status-item {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}

.ps-env-check {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 4px;
  min-width: 120px;
}

.ps-env-name {
  font-size: 12px;
}

.ps-env-time {
  flex: 0 0 auto;
  font-size: 11px;
  color: var(--fg-muted);
}

/* Version tab: the timeline is fixed at the top; the scrollable two-column area below fills the remaining height */
.ps-version-tab {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}

.ps-version-body {
  padding: 16px;
  overflow: auto;
}

.ps-create-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
}

.ps-create-row .btn {
  flex: none;
  white-space: nowrap;
}

.ps-input {
  flex: 1 1 auto;
  min-width: 0;
  height: 30px;
  padding: 0 9px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--surface);
  color: var(--fg);
  font-size: 13px;
  font-family: inherit;
  outline: none;
  box-sizing: border-box;
}

.ps-input:focus {
  border-color: var(--accent);
  box-shadow: var(--focus-ring);
}

.ps-empty-sm {
  color: var(--fg-subtle);
  font-size: 13px;
  padding: 16px;
  text-align: center;
}

.ps-list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.ps-list-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid var(--border-muted);
  border-radius: var(--radius);
  background: var(--surface);
  margin-bottom: 6px;
  cursor: pointer;
  transition: border-color 0.12s ease, background 0.12s ease;
}

.ps-list-item:hover {
  border-color: var(--border-strong);
}

.ps-list-item.active {
  border-color: var(--accent);
  background: var(--accent-subtle-2);
}

.ps-list-info {
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow: hidden;
}

.ps-list-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--fg);
}

.ps-list-meta {
  font-size: 11px;
  color: var(--fg-subtle);
}

.ps-list-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.ps-rename-input {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  font-family: inherit;
  padding: 2px 4px;
  border: 1px solid var(--accent);
  border-radius: 4px;
  box-sizing: border-box;
}

/* Migration two-column layout */
.ps-mig {
  display: flex;
  gap: 14px;
}

.ps-mig-list {
  width: 220px;
  flex-shrink: 0;
}

.ps-mig-list .btn-block {
  margin-bottom: 12px;
}

.ps-mig-editor {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

/* Guidance / empty state */
.ps-mig-guide {
  align-items: center;
  justify-content: center;
  padding: 20px;
}

.ps-guide-card {
  max-width: 360px;
  text-align: center;
  background: var(--surface-2);
  border: 1px dashed var(--border-strong);
  border-radius: var(--radius-lg);
  padding: 28px 24px;
}

.ps-guide-icon {
  font-size: 34px;
  color: var(--accent);
  margin-bottom: 8px;
}

.ps-guide-card h3 {
  margin: 0 0 8px;
  font-size: 16px;
  color: var(--fg);
}

.ps-guide-card p {
  margin: 0 0 14px;
  font-size: 13px;
  color: var(--fg-muted);
  line-height: 1.6;
}

.ps-guide-steps {
  text-align: left;
  margin: 0 0 18px;
  padding-left: 20px;
  font-size: 12px;
  color: var(--fg-muted);
  line-height: 1.9;
}

/* Title bar (create / edit) */
.ps-mig-titlebar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--border-muted);
}

.ps-mig-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--fg);
}

/* Version selection form (shared by create / edit) */
.ps-mig-pick-form {
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 12px;
  align-items: flex-end;
}

.ps-mig-pick {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
}

.ps-pick-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.ps-pick-label {
  font-size: 11px;
  color: var(--fg-muted);
}

.ps-pick-arrow {
  color: var(--accent);
  font-size: 16px;
  font-weight: 700;
  padding-bottom: 2px;
}

.ps-mig-select {
  min-width: 130px;
}

.ps-pick-create {
  margin-left: auto;
}

/* Warning hint */
.ps-mig-warn {
  font-size: 12px;
  color: var(--warning);
  background: var(--warning-subtle);
  border: 1px solid var(--warning-border);
  border-radius: 6px;
  padding: 8px 10px;
}

/* Empty steps state */
.ps-steps-empty {
  padding: 14px;
}

.ps-steps {
  border: 1px solid var(--border-muted);
  border-radius: 6px;
  padding: 10px;
}

.ps-steps-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--fg);
}

.ps-step-add {
  display: flex;
  gap: 4px;
  flex-wrap: wrap;
}

.ps-step {
  border: 1px solid var(--border-muted);
  border-radius: 5px;
  padding: 8px;
  margin-bottom: 8px;
  background: var(--surface-2);
}

.ps-step-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  color: var(--fg-muted);
  margin-bottom: 6px;
}

.ps-step-fields {
  display: flex;
  gap: 6px;
}

.ps-step-fields input {
  flex: 1;
  padding: 4px 6px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  font-size: 12px;
}

.ps-step textarea {
  width: 100%;
  box-sizing: border-box;
  font-family: 'Consolas', monospace;
  font-size: 12px;
  padding: 5px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  margin-bottom: 4px;
}

.ps-step-hint {
  font-size: 11px;
  color: var(--fg-subtle);
}

.ps-preview {
  border: 1px solid var(--border-muted);
  border-radius: 6px;
  padding: 10px;
}

.ps-preview-head {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--fg);
}

.ps-preview-head .btn {
  margin-left: auto;
}

.ps-code {
  background: var(--code-bg);
  color: var(--code-fg);
  padding: 14px 16px;
  border-radius: var(--radius);
  border: 1px solid var(--code-bg-2);
  font-size: 12.5px;
  font-family: var(--font-mono);
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 320px;
  overflow: auto;
  margin: 0;
}

.ps-del {
  align-self: flex-start;
}

/* ===== Version preview two-column layout ===== */
.ps-version-root {
  display: flex;
  flex: 1;
  min-height: 0;
  gap: 0;
  padding: 0 !important;
  overflow: hidden;
}

.ps-version-list {
  width: 304px;
  min-width: 0;
  flex-shrink: 0;
  box-sizing: border-box;
  padding: 16px;
  overflow-x: hidden;
  overflow-y: auto;
  border-right: 1px solid var(--border);
  background: var(--surface-2);
}

.ps-version-list .ps-list-item {
  cursor: pointer;
}

.ps-version-preview {
  flex: 1;
  min-width: 0;
  overflow-y: auto;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.ps-version-empty {
  color: var(--fg-subtle);
  font-size: 13px;
  padding: 40px 16px;
  text-align: center;
}

/* Preview panel header */
.ps-bp-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--border-muted);
}

.ps-bp-name {
  font-size: 15px;
  font-weight: 600;
  color: var(--fg);
  display: block;
}

.ps-bp-meta {
  font-size: 11px;
  color: var(--fg-subtle);
  margin-top: 2px;
  display: block;
}

/* Stats bar */
.ps-bp-stats {
  font-size: 11px;
  color: var(--fg-muted);
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

/* Structure tree */
.ps-bp-tree {
  flex: 1;
  min-height: 0;
  overflow: auto;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 8px;
  background: var(--surface-2);
}

.ps-bp-schema {
  margin-bottom: 8px;
}

.ps-bp-schema-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--accent);
  cursor: pointer;
  padding: 4px 6px;
  border-radius: var(--radius-sm);
}

.ps-bp-schema-name:hover {
  background: var(--accent-subtle);
}

.ps-bp-table {
  margin: 4px 0 4px 12px;
}

.ps-bp-table-name {
  font-size: 12px;
  font-weight: 600;
  color: var(--fg-muted);
  cursor: pointer;
  padding: 3px 6px;
  border-radius: var(--radius-sm);
}

.ps-bp-table-name:hover {
  background: var(--surface-3);
}

.ps-bp-table-comment {
  font-weight: 400;
  color: var(--fg-subtle);
  font-size: 11px;
  margin-left: 8px;
}

/* Field table */
.ps-bp-fields {
  margin: 4px 0 4px 12px;
  font-size: 11px;
}

.ps-bp-field-head {
  display: flex;
  background: var(--surface-3);
  border-bottom: 1px solid var(--border);
  font-weight: 600;
  color: var(--fg-muted);
  border-radius: var(--radius-sm) 3px 0 0;
}

.ps-bp-field-row {
  display: flex;
  border-bottom: 1px solid var(--surface-3);
  color: var(--fg-muted);
}

.ps-bp-field-row:last-child {
  border-bottom: none;
}

.ps-bp-col {
  padding: 3px 6px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ps-bp-col-name { width: 120px; flex-shrink: 0; }
.ps-bp-col-type { width: 90px; flex-shrink: 0; }
.ps-bp-col-len  { width: 60px; flex-shrink: 0; text-align: right; }
.ps-bp-col-nn   { width: 30px; flex-shrink: 0; text-align: center; }
.ps-bp-col-pk   { width: 30px; flex-shrink: 0; text-align: center; }
.ps-bp-col-def  { width: 90px; flex-shrink: 0; }
.ps-bp-col-comment { flex: 1; min-width: 0; }

/* Indexes */
.ps-bp-indexes {
  margin: 2px 0 6px 12px;
}

.ps-bp-index-title {
  font-size: 11px;
  font-weight: 600;
  color: var(--fg-muted);
  padding: 2px 6px;
}

.ps-bp-index-row {
  display: flex;
  gap: 8px;
  font-size: 11px;
  color: var(--fg-muted);
  padding: 2px 12px;
}

.ps-bp-index-name {
  font-weight: 500;
  color: var(--fg-muted);
  min-width: 80px;
}

.ps-bp-index-type {
  color: var(--fg-subtle);
  min-width: 50px;
}

.ps-bp-index-cols {
  color: var(--fg-subtle);
}

/* SQL preview section */
.ps-bp-sql-section {
  border: 1px solid var(--border-muted);
  border-radius: 6px;
  padding: 10px;
}

.ps-bp-sql-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--fg);
}
</style>
