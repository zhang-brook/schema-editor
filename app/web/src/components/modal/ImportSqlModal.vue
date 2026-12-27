<script setup lang="ts">
import { ref, watch, computed } from 'vue'
import { useEditorStore } from '@/stores/editor'
import AppSelect from '@/components/ui/AppSelect.vue'
import { useEscClose } from '@/composables/useEscClose'
import { useEnterConfirm } from '@/composables/useEnterConfirm'
import { getUnifiedTypeCandidates, type ParsedColumn } from 'schema-editor-core/utils/sql-parser'
import { DEFAULT_UNIFIED_TYPES } from 'schema-editor-core/utils/unified-types'
import type { SqlDialect } from 'schema-editor-core/utils/sql-generator/shared'

const store = useEditorStore()

// Line numbers
const textareaRef = ref<HTMLTextAreaElement | null>(null)
const lineNumbersRef = ref<HTMLElement | null>(null)

const lineCount = computed(() => {
  const text = store.importSqlText
  if (!text) return 1
  return text.split('\n').length
})

function syncLineNumbersScroll() {
  if (textareaRef.value && lineNumbersRef.value) {
    lineNumbersRef.value.scrollTop = textareaRef.value.scrollTop
  }
}

// Debounced parsing
let parseTimer: ReturnType<typeof setTimeout> | null = null
watch(
  () => store.importSqlText,
  () => {
    if (parseTimer) clearTimeout(parseTimer)
    parseTimer = setTimeout(() => store.parseImportSql(), 500)
  },
)

// Preview summary
const parsedSummary = computed(() => {
  const tables = store.importSqlParsedTables
  if (tables.length === 0) return null
  const totalFields = tables.reduce((s, tbl) => s + tbl.columns.length, 0)
  const totalConstraints = tables.reduce((s, tbl) => s + tbl.constraints.length, 0)
  return { tableCount: tables.length, fieldCount: totalFields, constraintCount: totalConstraints }
})

// Allow Enter to confirm only when the target schema is ready and the import button is enabled
const canImport = computed(() =>
  !!parsedSummary.value && (store.importSqlTargetMode !== 'existing' || store.importSqlTargetSchemaIdx >= 0),
)

// Schema list (used for target selection)
const schemaOptions = computed(() => {
  return store.schemas.map((s, i) => ({ name: s.schema, index: i }))
})

const targetSchemaOptions = computed(() =>
  schemaOptions.value.map(opt => ({ value: opt.index, label: opt.name })),
)

function setTargetSchema(value: number) {
  store.importSqlTargetSchemaIdx = value
  store.importSqlDetectedSchema = null
}

// Expand/collapse table preview
const expandedTables = ref(new Set<number>())
function toggleTableExpand(idx: number) {
  if (expandedTables.value.has(idx)) {
    expandedTables.value.delete(idx)
  } else {
    expandedTables.value.add(idx)
  }
}

// Dialect options
const dialectOptions = [
  { value: 'auto' as const, label: 'auto' },
  { value: 'mysql' as const, label: 'MySQL' },
  { value: 'postgresql' as const, label: 'PostgreSQL' },
  { value: 'sqlite' as const, label: 'SQLite' },
]

// Format column type for display
function formatColType(col: ParsedColumn): string {
  let display = col.rawType
  if (col.length != null) {
    display += `(${col.length}`
    if (col.scale != null) {
      display += `,${col.scale}`
    }
    display += ')'
  }
  const flags: string[] = []
  if (col.primaryKey) flags.push('PK')
  if (col.notNull) flags.push('NN')
  if (col.autoIncrement) flags.push('AI')
  if (col.unique) flags.push('UQ')
  if (flags.length > 0) display += ' ' + flags.join(' ')
  return display
}

// ===== Unified type matching (optional) =====
const RAW_TYPE_SENTINEL = ''
const effectiveImportDialect = computed<SqlDialect>(() => store.importSqlDialect === 'auto' ? 'mysql' : store.importSqlDialect)
const importUnifiedTypes = computed(() => store.commonConfig?.unified_types ?? DEFAULT_UNIFIED_TYPES)

function unifiedTypeCandidates(col: ParsedColumn) {
  if (!store.importSqlMatchUnifiedTypes) return []
  return getUnifiedTypeCandidates(col, effectiveImportDialect.value, importUnifiedTypes.value)
}

function unifiedTypeChoiceKey(ti: number, ci: number): string {
  return `${ti}:${ci}`
}

/** Effective select value: explicit choice if still valid, otherwise the closest automatic match */
function currentUnifiedTypeChoice(ti: number, ci: number, candidates: { name: string }[]): string {
  const stored = store.importSqlUnifiedTypeChoices[unifiedTypeChoiceKey(ti, ci)]
  if (stored === null) return RAW_TYPE_SENTINEL
  if (stored !== undefined && candidates.some(candidate => candidate.name === stored)) return stored
  return candidates[0]?.name ?? RAW_TYPE_SENTINEL
}

function onUnifiedTypeChoiceChange(ti: number, ci: number, value: string) {
  const key = unifiedTypeChoiceKey(ti, ci)
  if (value === RAW_TYPE_SENTINEL) {
    store.importSqlUnifiedTypeChoices[key] = null
  } else {
    store.importSqlUnifiedTypeChoices[key] = value
  }
}

function formatConstraintType(type: string): string {
  const map: Record<string, string> = {
    PRIMARY_KEY: 'PRIMARY KEY',
    UNIQUE: 'UNIQUE',
    INDEX: 'INDEX',
    FULLTEXT: 'FULLTEXT',
    SPATIAL: 'SPATIAL',
  }
  return map[type] || type
}

// Categorize errors and warnings
const errors = computed(() => store.importSqlErrors.filter(e => e.type === 'error'))
const warnings = computed(() => store.importSqlErrors.filter(e => e.type === 'warning'))

// Hint for the schema detected in the SQL
const detectedSchemaHint = computed(() => {
  const schema = store.importSqlDetectedSchema
  if (!schema) return null
  const matched = store.schemas.some(s => s.schema === schema)
  return { schema, matched }
})

/** Get the effective display name of the parsed table at idx (edited name or original parsed name) */
function getEffectiveTableName(idx: number): string {
  const edited = store.importSqlTableNameEdits[idx]
  if (edited !== undefined && edited.trim()) return edited.trim()
  return store.importSqlParsedTables[idx]?.name ?? ''
}

/** Handle user edits to the table name */
function onTableNameEdit(idx: number, val: string) {
  const trimmed = val.trim()
  const originalName = store.importSqlParsedTables[idx]?.name ?? ''
  if (trimmed && trimmed !== originalName) {
    store.importSqlTableNameEdits[idx] = trimmed
  } else {
    delete store.importSqlTableNameEdits[idx]
  }
}

// ESC closes the modal
useEscClose(computed(() => store.showImportSqlModal), () => { store.showImportSqlModal = false })

// ENTER to import: use Ctrl/Cmd + ENTER when focus is in the SQL textarea (avoids conflict with newline)
useEnterConfirm(computed(() => store.showImportSqlModal), () => {
  if (canImport.value) store.confirmImportSql()
}, textareaRef)
</script>

<template>
  <div class="modal-overlay" v-if="store.showImportSqlModal" @click.self="store.showImportSqlModal = false">
    <div class="modal-box modal-lg">
      <div class="modal-header">
        <h3>{{ $t('importSqlModal.title') }}</h3>
        <button class="modal-close-btn" @click="store.showImportSqlModal = false">&times;</button>
      </div>

      <!-- Dialect selection -->
      <div class="form-group">
        <label class="form-label">{{ $t('importSqlModal.dialect') }}</label>
        <div class="radio-group">
          <label v-for="opt in dialectOptions" :key="opt.value" class="radio-label">
            <input
              type="radio"
              class="radio"
              :value="opt.value"
              v-model="store.importSqlDialect"
              @change="store.parseImportSql()"
            />
            {{ opt.label === 'auto' ? $t('importSqlModal.autoDetect') : opt.label }}
          </label>
        </div>
      </div>

      <!-- Optional unified type matching -->
      <div class="form-group">
        <label class="checkbox-label match-unified-row">
          <input type="checkbox" class="checkbox" v-model="store.importSqlMatchUnifiedTypes" />
          <span>{{ $t('importSqlModal.matchUnifiedTypes') }}</span>
        </label>
        <div class="field-hint">{{ $t('importSqlModal.matchUnifiedTypesHint') }}</div>
      </div>

      <!-- SQL input area -->
      <div class="form-group">
        <label class="form-label">{{ $t('importSqlModal.sqlInput') }}</label>
        <div class="sql-input-container">
          <div ref="lineNumbersRef" class="line-numbers" aria-hidden="true">
            <span v-for="n in lineCount" :key="n" class="line-number">{{ n }}</span>
          </div>
          <textarea
            ref="textareaRef"
            class="sql-textarea"
            v-model="store.importSqlText"
            :placeholder="$t('importSqlModal.sqlPlaceholder')"
            spellcheck="false"
            @scroll="syncLineNumbersScroll"
          ></textarea>
        </div>
      </div>

      <!-- Parse errors -->
      <div v-if="errors.length > 0" class="parse-errors">
        <div v-for="(err, i) in errors" :key="'err-' + i" class="parse-msg parse-msg-error">
          <span v-if="err.line > 0">L{{ err.line }}: </span>{{ err.message }}
        </div>
      </div>

      <!-- Parse warnings -->
      <div v-if="warnings.length > 0" class="parse-warnings">
        <div v-for="(warn, i) in warnings" :key="'warn-' + i" class="parse-msg parse-msg-warning">
          <span v-if="warn.line > 0">L{{ warn.line }}: </span>{{ warn.message }}
        </div>
      </div>

      <!-- Parsed result preview -->
      <div v-if="parsedSummary" class="preview-section">
        <div class="preview-header">
          <span class="preview-title">{{ $t('importSqlModal.parsedTables') }}</span>
          <span class="preview-summary">
            {{ $t('importSqlModal.summary', { tables: parsedSummary.tableCount, fields: parsedSummary.fieldCount, indexes: parsedSummary.constraintCount }) }}
          </span>
        </div>

        <div class="table-list">
          <div
            v-for="(table, ti) in store.importSqlParsedTables"
            :key="ti"
            class="table-card"
          >
            <div class="table-card-header" @click="toggleTableExpand(ti)">
              <span class="table-card-toggle">{{ expandedTables.has(ti) ? '▾' : '▸' }}</span>
              <input
                class="table-name-input"
                :value="getEffectiveTableName(ti)"
                @input="onTableNameEdit(ti, ($event.target as HTMLInputElement).value)"
                @click.stop
                :title="$t('importSqlModal.editTableName')"
              />
              <span class="table-card-meta">
                {{ table.columns.length }} {{ $t('importSqlModal.fields') }}
                <template v-if="table.constraints.length">
                  , {{ table.constraints.length }} {{ $t('importSqlModal.indexes') }}
                </template>
                <template v-if="table.options.engine">
                  , ENGINE={{ table.options.engine }}
                </template>
                <template v-if="table.options.charset">
                  , CHARSET={{ table.options.charset }}
                </template>
              </span>
            </div>
            <div v-if="expandedTables.has(ti)" class="table-card-body">
              <!-- Column list -->
              <table v-if="table.columns.length > 0" class="preview-table">
                <thead>
                  <tr>
                    <th>{{ $t('importSqlModal.colName') }}</th>
                    <th>{{ $t('importSqlModal.colType') }}</th>
                    <th>{{ $t('importSqlModal.colDefault') }}</th>
                    <th>{{ $t('importSqlModal.colComment') }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(col, ci) in table.columns" :key="ci">
                    <td class="col-name">{{ col.name }}</td>
                    <td class="col-type">
                      <template v-if="unifiedTypeCandidates(col).length > 0">
                        <select
                          class="unified-type-select"
                          :value="currentUnifiedTypeChoice(ti, ci, unifiedTypeCandidates(col))"
                          @change="onUnifiedTypeChoiceChange(ti, ci, ($event.target as HTMLSelectElement).value)"
                        >
                          <option v-for="ut in unifiedTypeCandidates(col)" :key="ut.name" :value="ut.name" :title="ut.description">
                            {{ ut.name }}
                          </option>
                          <option :value="RAW_TYPE_SENTINEL">{{ $t('importSqlModal.keepRawType', { type: formatColType(col) }) }}</option>
                        </select>
                        <span class="col-type-raw">{{ formatColType(col) }}</span>
                      </template>
                      <template v-else>{{ formatColType(col) }}</template>
                    </td>
                    <td class="col-default">{{ col.defaultValue || '-' }}</td>
                    <td class="col-comment">{{ col.comment || '-' }}</td>
                  </tr>
                </tbody>
              </table>

              <!-- Constraint list -->
              <div v-if="table.constraints.length > 0" class="constraint-section">
                <span class="constraint-title">{{ $t('importSqlModal.constraints') }}:</span>
                <span
                  v-for="(c, ci) in table.constraints"
                  :key="ci"
                  class="constraint-item"
                  :title="c.comment || undefined"
                >
                  {{ formatConstraintType(c.type) }}
                  <template v-if="c.name">`{{ c.name }}`</template>
                  ({{ c.columns.map(col => col.name + (col.sortOrder ? ' ' + col.sortOrder : '')).join(', ') }})
                  <template v-if="c.comment"> — {{ c.comment }}</template>
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Import target -->
      <div v-if="parsedSummary" class="import-target">
        <label class="form-label">{{ $t('importSqlModal.target') }}</label>

        <!-- Smart detection hint for SQL schema -->
        <div v-if="detectedSchemaHint" class="schema-detect-hint">
          <template v-if="detectedSchemaHint.matched">
            {{ $t('importSqlModal.schemaDetectedMatched', { schema: detectedSchemaHint.schema }) }}
          </template>
          <template v-else>
            {{ $t('importSqlModal.schemaDetectedNew', { schema: detectedSchemaHint.schema }) }}
          </template>
        </div>

        <div class="radio-group">
          <label class="radio-label">
            <input type="radio" class="radio" value="new" v-model="store.importSqlTargetMode" @change="store.importSqlDetectedSchema = null" />
            {{ $t('importSqlModal.newSchema') }}
          </label>
          <label class="radio-label">
            <input type="radio" class="radio" value="existing" v-model="store.importSqlTargetMode" @change="store.importSqlDetectedSchema = null" />
            {{ $t('importSqlModal.existingSchema') }}
          </label>
        </div>
        <div class="target-input-row">
          <input
            v-if="store.importSqlTargetMode === 'new'"
            class="form-input target-input"
            v-model="store.importSqlNewSchemaName"
            :placeholder="$t('importSqlModal.schemaNamePlaceholder')"
            @input="store.importSqlDetectedSchema = null"
          />
          <AppSelect
            v-else
            :model-value="store.importSqlTargetSchemaIdx >= 0 ? store.importSqlTargetSchemaIdx : undefined"
            :options="targetSchemaOptions"
            :placeholder="$t('importSqlModal.selectSchema')"
            @update:model-value="setTargetSchema"
          />
        </div>
      </div>

      <!-- Action buttons -->
      <div class="modal-actions">
        <button class="btn" @click="store.showImportSqlModal = false">
          {{ $t('importSqlModal.cancel') }}
        </button>
        <button
          class="btn btn-primary"
          @click="store.confirmImportSql()"
          :disabled="!canImport"
        >
          {{ $t('importSqlModal.importBtn') }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.modal-box {
  max-width: 720px;
}

.form-group {
  margin-bottom: 12px;
}

.match-unified-row {
  font-size: 12px;
  color: var(--fg);
}

.field-hint {
  margin-top: 2px;
  font-size: 11px;
  color: var(--fg-subtle);
}

/* Dialect selector */
.radio-group {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
}

.radio-label {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: var(--fg-muted);
  cursor: pointer;
}

/* SQL textarea — with line numbers */
.sql-input-container {
  display: flex;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  overflow: hidden;
  transition: border-color .15s;
  min-height: 120px;
  max-height: 250px;
}

.sql-input-container:focus-within {
  border-color: var(--accent);
}

.line-numbers {
  flex-shrink: 0;
  width: 36px;
  padding: 8px 0;
  background: var(--surface-2);
  border-right: 1px solid var(--border);
  overflow: hidden;
  user-select: none;
  text-align: right;
}

.line-number {
  display: block;
  padding: 0 6px 0 2px;
  font-size: 12px;
  font-family: 'Consolas', 'Monaco', 'Courier New', monospace;
  line-height: 1.6;
  color: var(--fg-subtle);
}

.sql-textarea {
  flex: 1;
  padding: 8px 10px;
  border: none;
  border-radius: 0;
  font-size: 12px;
  font-family: 'Consolas', 'Monaco', 'Courier New', monospace;
  color: var(--fg);
  resize: none;
  tab-size: 2;
  line-height: 1.6;
  outline: none;
}

.sql-textarea::placeholder {
  color: var(--fg-subtle);
}

/* Parse messages */
.parse-errors,
.parse-warnings {
  margin-bottom: 10px;
}

.parse-msg {
  font-size: 11px;
  padding: 4px 8px;
  border-radius: var(--radius-sm);
  margin-bottom: 3px;
}

.parse-msg-error {
  background: var(--danger-subtle);
  color: var(--danger);
  border: 1px solid var(--danger-border);
}

.parse-msg-warning {
  background: var(--warning-subtle);
  color: var(--warning);
  border: 1px solid var(--warning-border);
}

/* Preview section */
.preview-section {
  margin-bottom: 14px;
  border: 1px solid var(--border);
  border-radius: 6px;
  overflow: hidden;
}

.preview-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 6px 10px;
  background: var(--surface-2);
  border-bottom: 1px solid var(--border);
}

.preview-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--fg);
}

.preview-summary {
  font-size: 11px;
  color: var(--fg-muted);
}

/* Table card list */
.table-list {
  max-height: 260px;
  overflow-y: auto;
}

.table-card {
  border-bottom: 1px solid var(--border-muted);
}

.table-card:last-child {
  border-bottom: none;
}

.table-card-header {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  cursor: pointer;
  transition: background .1s;
}

.table-card-header:hover {
  background: var(--accent-subtle-2);
}

.table-card-toggle {
  font-size: 10px;
  color: var(--fg-subtle);
  width: 14px;
  flex-shrink: 0;
}

.table-card-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--fg);
}

/* Table name edit input */
.table-name-input {
  font-size: 13px;
  font-weight: 600;
  color: var(--fg);
  border: 1px solid transparent;
  background: transparent;
  padding: 2px 4px;
  border-radius: var(--radius-sm);
  width: auto;
  min-width: 80px;
  max-width: 200px;
  font-family: inherit;
  transition: border-color .15s, background .15s;
}

.table-name-input:hover {
  border-color: var(--border-strong);
  background: var(--surface);
}

.table-name-input:focus {
  outline: none;
  border-color: var(--accent);
  background: var(--surface);
  box-shadow: 0 0 0 1px var(--accent-border);
}

.table-card-meta {
  font-size: 10px;
  color: var(--fg-subtle);
  margin-left: auto;
}

.table-card-body {
  padding: 6px 10px 8px;
  background: var(--surface-2);
}

/* Preview table */
.preview-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 11px;
  margin-bottom: 6px;
}

.preview-table th {
  text-align: left;
  padding: 3px 6px;
  background: var(--surface-3);
  color: var(--fg-muted);
  font-weight: 500;
  border-bottom: 1px solid var(--border);
}

.preview-table td {
  padding: 2px 6px;
  border-bottom: 1px solid var(--surface-3);
  color: var(--fg);
}

.col-name {
  font-weight: 500;
  color: var(--fg);
}

.col-type {
  font-family: 'Consolas', 'Monaco', monospace;
  font-size: 10px;
  color: var(--fg-muted);
}

.unified-type-select {
  max-width: 150px;
  font-family: inherit;
  font-size: 10px;
  padding: 1px 2px;
  color: var(--fg);
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
}

.col-type-raw {
  display: block;
  margin-top: 1px;
  font-size: 10px;
  color: var(--fg-subtle);
}

.col-default {
  font-family: 'Consolas', 'Monaco', monospace;
  font-size: 10px;
  color: var(--fg-muted);
}

.col-comment {
  color: var(--fg-muted);
  max-width: 120px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Constraints */
.constraint-section {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  align-items: center;
}

.constraint-title {
  font-size: 10px;
  color: var(--fg-subtle);
  font-weight: 500;
}

.constraint-item {
  font-size: 10px;
  color: var(--fg-muted);
  background: var(--surface-3);
  padding: 1px 5px;
  border-radius: 2px;
  font-family: 'Consolas', 'Monaco', monospace;
}

/* SQL schema detection hint */
.schema-detect-hint {
  font-size: 11px;
  color: var(--accent);
  background: var(--accent-subtle);
  padding: 5px 8px;
  border-radius: var(--radius-sm);
  margin-bottom: 8px;
  border: 1px solid var(--accent-border);
}

/* Import target */
.import-target {
  margin-bottom: 14px;
}

.target-input-row {
  margin-top: 6px;
}

.target-input {
  width: 100%;
  box-sizing: border-box;
}

</style>
