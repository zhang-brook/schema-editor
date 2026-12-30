<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useEditorStore } from '@/stores/editor'
import AppSelect from '@/components/ui/AppSelect.vue'
import AppButton from '@/components/ui/AppButton.vue'
import SegmentedSwitch from '@/components/ui/SegmentedSwitch.vue'
import SearchIcon from '@/components/icon/SearchIcon.vue'
import CopyIcon from '@/components/icon/CopyIcon.vue'
import { useColumnResize } from '@/composables/useColumnResize'
import { displayDefault, displayFieldLength, displayFieldScale, parseDefaultInput, parseFieldLengthInput, parseFieldScaleInput } from 'schema-editor-core/utils/file-helpers'
import { buildFieldComment, type SqlDialect } from 'schema-editor-core/utils/sql-generator/shared'
import type { Field, CommentOption } from 'schema-editor-core/types/schema'
import FieldCommentInput from './FieldCommentInput.vue'

const store = useEditorStore()
const { t } = useI18n()

// ===== Columns =====
type ColumnId = 'name' | 'type' | 'length' | 'scale' | 'nn' | 'pk' | 'default' | 'quote' | 'onUpdate' | 'comment' | 'removed'
type PresetId = 'compact' | 'standard' | 'full'

interface ColumnDef {
  id: ColumnId
  labelKey: string
  width: number
  min?: number
  resizable?: boolean
  sticky?: 'left'
  /** Column header rendered as a symbol (kept short for narrow columns) */
  symbol?: string
  helpKey?: string
  presets: readonly PresetId[]
}

const ALL_PRESETS: readonly PresetId[] = ['compact', 'standard', 'full']
const ACTIONS_WIDTH = 108

/** Columns in display order. `name` is frozen to the left; the actions column is appended and frozen to the right. */
const COLUMNS: readonly ColumnDef[] = [
  { id: 'name', labelKey: 'fieldTable.fieldName', width: 216, min: 160, resizable: true, sticky: 'left', presets: ALL_PRESETS },
  { id: 'type', labelKey: 'fieldTable.type', width: 186, min: 150, resizable: true, presets: ALL_PRESETS },
  { id: 'length', labelKey: 'fieldTable.length', width: 116, min: 100, resizable: true, presets: ['standard', 'full'] },
  { id: 'scale', labelKey: 'fieldTable.scale', width: 112, min: 100, resizable: true, presets: ['standard', 'full'] },
  { id: 'nn', labelKey: 'fieldTable.nn', width: 46, presets: ALL_PRESETS },
  { id: 'pk', labelKey: 'fieldTable.pk', width: 46, presets: ALL_PRESETS },
  { id: 'default', labelKey: 'fieldTable.default', width: 184, min: 120, resizable: true, presets: ALL_PRESETS },
  { id: 'quote', labelKey: 'fieldTable.quoteDefault', width: 56, symbol: '“?”', helpKey: 'fieldTable.quoteDefaultHint', presets: ['full'] },
  { id: 'onUpdate', labelKey: 'fieldTable.onUpdate', width: 104, helpKey: 'fieldTable.onUpdateHint', presets: ['full'] },
  { id: 'comment', labelKey: 'fieldTable.comment', width: 210, min: 130, resizable: true, presets: ALL_PRESETS },
  { id: 'removed', labelKey: 'fieldTable.removed', width: 58, presets: ['full'] },
]

// Resizable column widths: reuse the last adjustment per column (defaults if never adjusted)
const { widths, widthStyle, onResizeStart } = useColumnResize(
  'schema-editor.fieldTableColWidths',
  COLUMNS.filter(col => col.resizable).map(col => ({ key: col.id, min: col.min ?? 100, defaultWidth: col.width })),
)

// ===== Column presets (persisted) =====
const PRESET_KEY = 'schema-editor.fieldTablePreset'

function loadPreset(): PresetId {
  if (typeof localStorage === 'undefined') return 'standard'
  const stored = localStorage.getItem(PRESET_KEY)
  return stored === 'compact' || stored === 'full' ? stored : 'standard'
}

const preset = ref<PresetId>(loadPreset())

function setPreset(value: string) {
  preset.value = value as PresetId
  if (typeof localStorage !== 'undefined') localStorage.setItem(PRESET_KEY, value)
}

const presetSegments = computed(() => [
  { value: 'compact', label: t('fieldTable.presetCompact') },
  { value: 'standard', label: t('fieldTable.presetStandard') },
  { value: 'full', label: t('fieldTable.presetFull') },
])

const visibleColumns = computed(() => COLUMNS.filter(col => col.presets.includes(preset.value)))

/** Table width = sum of visible column widths + the frozen actions column; the table also stretches to fill narrower cards */
const tableWidth = computed(() => {
  let total = ACTIONS_WIDTH
  for (const col of visibleColumns.value) total += widths[col.id] ?? col.width
  return total
})

// ===== Quick filter =====
const filterText = ref('')

/** Visible rows as { field, idx } pairs; idx stays the real index in table.fields so moves and deletes keep working while filtering */
const rows = computed(() => {
  const fields = store.currentTable?.fields ?? []
  const list = fields.map((field, idx) => ({ field, idx }))
  const query = filterText.value.trim().toLowerCase()
  if (!query) return list
  return list.filter(({ field }) => {
    const resolved = store.getResolvedField(field)
    return [field.field_name, store.fieldTypeDisplay(field), field.unified_type ?? '', resolved.comment ?? '']
      .some(text => String(text).toLowerCase().includes(query))
  })
})

// ===== Horizontal scroll state (frozen column shadows + footer hint) =====
const scroller = ref<HTMLElement | null>(null)
const canScrollLeft = ref(false)
const canScrollRight = ref(false)
/** Width of the visible scroll viewport; the expanded row content is clamped to it so it never hides behind horizontal scroll */
const viewportWidth = ref(0)
const overflowX = computed(() => canScrollLeft.value || canScrollRight.value)

function updateScrollState() {
  const el = scroller.value
  if (!el) return
  canScrollLeft.value = el.scrollLeft > 1
  canScrollRight.value = el.scrollLeft + el.clientWidth < el.scrollWidth - 1
  viewportWidth.value = el.clientWidth
}

let resizeObserver: ResizeObserver | null = null

onMounted(() => {
  updateScrollState()
  if (scroller.value && typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(updateScrollState)
    resizeObserver.observe(scroller.value)
  }
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  if (highlightTimer) clearTimeout(highlightTimer)
  rowRefs.length = 0
})

watch([visibleColumns, () => rows.value.length, filterText], () => {
  void nextTick(updateScrollState)
})

// ===== Row selection =====
const selectedKey = ref<string | null>(null)
const highlightedKey = ref<string | null>(null)
let highlightTimer: ReturnType<typeof setTimeout> | null = null
const rowRefs: (HTMLElement | null)[] = []

function setRowRef(el: unknown, idx: number) {
  rowRefs[idx] = el as HTMLElement | null
}

function keyOf(field: Field): string {
  return store.fieldKey(store.currentSchema!, store.currentTable!, field)
}

// Global search jump: scroll to the target field row and flash it briefly
watch(
  () => store.searchFocusTarget,
  async (target) => {
    if (!target || target.kind !== 'field') return
    const schema = store.currentSchema
    const table = store.currentTable
    if (!schema || !table || schema.schema !== target.schemaName || table.name !== target.tableName) return
    const field = table.fields[target.rowIdx]
    if (!field) {
      store.clearSearchFocus(target.nonce)
      return
    }
    // Clear the quick filter so the matched row cannot be hidden
    filterText.value = ''
    selectedKey.value = keyOf(field)
    highlightedKey.value = keyOf(field)
    await nextTick()
    rowRefs[target.rowIdx]?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    if (highlightTimer) clearTimeout(highlightTimer)
    highlightTimer = setTimeout(() => { highlightedKey.value = null }, 2000)
    store.clearSearchFocus(target.nonce)
  },
  { immediate: true },
)

// ===== Direct add field (no modal) =====
const fieldNameInputRefs: (HTMLInputElement | null)[] = []

function setFieldNameInputRef(el: unknown, idx: number) {
  fieldNameInputRefs[idx] = el as HTMLInputElement | null
}

async function handleDirectAddField() {
  const newIdx = store.currentTable!.fields.length
  store.directAddField(store.selectedSchemaIdx, store.selectedTableIdx)
  filterText.value = ''
  await nextTick()
  fieldNameInputRefs[newIdx]?.focus()
}

function handleFieldNameChange(field: Field, newName: string) {
  store.updateFieldName(store.currentTable!, field, newName)
}

/** Toggle whether the field has a default value */
function toggleHasDefault(field: Field) {
  if (field.default !== undefined) {
    store.updateFieldProps(store.currentTable!, field, { default: undefined, quote_default: undefined })
  } else {
    store.updateFieldProps(store.currentTable!, field, { default: '' })
  }
}

/** Copy the display text of the default value (empty values are not copyable) */
async function copyDefault(field: Field) {
  const text = displayDefault(field.default)
  if (!text) return
  try {
    await navigator.clipboard.writeText(text)
    store.showToast(t('fieldTable.copiedDefault', { value: text }))
  } catch {
    // Clipboard unavailable (e.g. insecure context): keep the cell silent
  }
}

// ===== Drag-and-drop for Fields =====
const dragFieldIdx = ref(-1)

function onDragStart(e: DragEvent, idx: number) {
  dragFieldIdx.value = idx
  if (e.dataTransfer) {
    e.dataTransfer.effectAllowed = 'move'
  }
  const tr = (e.currentTarget as HTMLElement).closest('tr')
  tr?.classList.add('row-dragging')
}

function onDragOver(e: DragEvent) {
  e.preventDefault()
  if (e.dataTransfer) {
    e.dataTransfer.dropEffect = 'move'
  }
  ;(e.currentTarget as HTMLElement)?.classList.add('drag-over-row')
}

function onDragLeave(e: DragEvent) {
  ;(e.currentTarget as HTMLElement)?.classList.remove('drag-over-row')
}

function onDrop(e: DragEvent, toIdx: number) {
  e.preventDefault()
  ;(e.currentTarget as HTMLElement)?.classList.remove('drag-over-row')
  const fromIdx = dragFieldIdx.value
  if (fromIdx < 0 || fromIdx === toIdx || !store.currentTable) return
  store.moveField(store.currentTable, fromIdx, toIdx)
  dragFieldIdx.value = -1
}

function onDragEnd(e: DragEvent) {
  const tr = (e.currentTarget as HTMLElement).closest('tr')
  tr?.classList.remove('row-dragging')
  document.querySelectorAll('.drag-over-row, .drag-over-tail').forEach(el => el.classList.remove('drag-over-row', 'drag-over-tail'))
  dragFieldIdx.value = -1
}

/** When ON UPDATE is checked, prefill fractional-second precision from the field length (datetime(3) → 3); lengths outside 0-6 are ignored */
function defaultOnUpdatePrecision(field: Field): number | undefined {
  const len = field.field_length
  return typeof len === 'number' && len >= 0 && len <= 6 ? len : undefined
}

/** Toggle MySQL ON UPDATE CURRENT_TIMESTAMP */
function toggleOnUpdate(field: Field, checked: boolean) {
  store.updateFieldProps(store.currentTable!, field, checked
    ? { on_update_current_timestamp: true, on_update_current_timestamp_precision: defaultOnUpdatePrecision(field) }
    : { on_update_current_timestamp: undefined, on_update_current_timestamp_precision: undefined })
}

/** Selecting a unified type only clears field_type; the user decides whether to override length and scale */
function handleUnifiedTypeChange(field: Field, value: string) {
  if (value) {
    store.updateFieldProps(store.currentTable!, field, {
      unified_type: value,
      field_type: undefined,
      // quote_default for unified-type fields is decided by the type definition; clear the field-level setting
      quote_default: undefined,
    }, `unified-type:${field.field_name}`)
  } else {
    store.updateFieldProps(store.currentTable!, field, { unified_type: undefined }, `unified-type:${field.field_name}`)
  }
}

/** Get the placeholder value configured in the unified type definition (prefer the MySQL value) */
function getUnifiedTypePlaceholder(field: Field, key: 'length' | 'scale'): string {
  if (!field.unified_type || !store.commonConfig?.unified_types) return ''
  const def = store.commonConfig.unified_types.find(ut => ut.name === field.unified_type)
  if (!def) return ''
  const val = def.mysql[key]
  return val !== undefined && val !== null ? String(val) : ''
}

/** Get the default-value input component type from the unified type definition */
function getDefaultInputType(field: Field): string {
  if (!field.unified_type || !store.commonConfig?.unified_types) return ''
  const def = store.commonConfig.unified_types.find(ut => ut.name === field.unified_type)
  return def?.default_input || ''
}

/** Live preview of comment option meaning for the given dialect */
function commentOptionsPreview(field: Field, dialect: SqlDialect): string {
  return buildFieldComment(field, dialect)
}

/** Edit one column of a comment option (label/value/mysql/postgresql) */
function onCommentOptionInput(field: Field, idx: number, key: keyof CommentOption, value: string) {
  store.updateFieldCommentOption(store.currentTable!, field, idx, key, value)
}

function onDropTailOver(e: DragEvent) {
  e.preventDefault()
  if (e.dataTransfer) {
    e.dataTransfer.dropEffect = 'move'
  }
  ;(e.currentTarget as HTMLElement)?.classList.add('drag-over-tail')
}

function onDropTailLeave(e: DragEvent) {
  ;(e.currentTarget as HTMLElement)?.classList.remove('drag-over-tail')
}

function onDropTail(e: DragEvent) {
  e.preventDefault()
  ;(e.currentTarget as HTMLElement)?.classList.remove('drag-over-tail')
  const fromIdx = dragFieldIdx.value
  if (fromIdx < 0 || !store.currentTable) return
  const arr = store.currentTable.fields
  if (fromIdx === arr.length - 1) return
  store.moveField(store.currentTable, fromIdx, arr.length)
  dragFieldIdx.value = -1
}

/** Dialect cards shown in the expanded row: resolved type + per-database overrides */
const DIALECTS: readonly SqlDialect[] = ['mysql', 'postgresql', 'sqlite']

/** Display name for a SQL dialect (labels live under fieldTable.mysql / postgresql / sqlite) */
const DIALECT_LABEL_KEYS: Record<SqlDialect, 'fieldTable.mysql' | 'fieldTable.postgresql' | 'fieldTable.sqlite'> = {
  mysql: 'fieldTable.mysql',
  postgresql: 'fieldTable.postgresql',
  sqlite: 'fieldTable.sqlite',
}

function dialectLabel(db: SqlDialect): string {
  return t(DIALECT_LABEL_KEYS[db])
}

/** Text shown in a dialect override input (empty string when unset) */
function overrideText(field: Field, db: SqlDialect, key: string): string {
  const val = store.getFieldOverrideValue(field, db, key)
  return val === '' || val == null ? '' : String(val)
}
</script>

<template>
  <div class="section-card" v-if="store.currentTable">
    <!-- Toolbar: title + count / filter + column preset + add actions -->
    <div class="table-toolbar">
      <div class="table-title">
        <span>{{ $t('fieldTable.fields') }}</span>
        <span class="table-count">
          {{ filterText.trim() ? `${rows.length} / ${store.currentTable.fields.length}` : $t('fieldTable.badge', { n: store.currentTable.fields.length }) }}
        </span>
      </div>
      <div class="table-filters">
        <label class="table-filter">
          <SearchIcon />
          <input v-model="filterText" type="text" spellcheck="false" :placeholder="$t('fieldTable.filterPlaceholder')" :aria-label="$t('fieldTable.filterPlaceholder')" />
        </label>
        <SegmentedSwitch :model-value="preset" :options="presetSegments" @update:model-value="setPreset" />
        <div class="table-actions">
          <AppButton size="sm" variant="primary" @click="handleDirectAddField">{{ $t('fieldTable.addField') }}</AppButton>
          <AppButton size="sm" :disabled="!store.commonConfig" @click="store.openAddFieldModal(store.selectedSchemaIdx, store.selectedTableIdx, 'common')">{{ $t('fieldTable.addCommonField') }}</AppButton>
        </div>
      </div>
    </div>

    <!-- Scroll area: the name column stays frozen on the left, the actions column on the right -->
    <div
      ref="scroller"
      class="table-scroll"
      :class="{ 'is-scrolled-left': canScrollLeft, 'is-scrolled-right': canScrollRight }"
      @scroll.passive="updateScrollState"
    >
      <table class="fields-table" :style="{ width: `${tableWidth}px` }">
        <thead>
          <tr>
            <th
              v-for="col in visibleColumns"
              :key="col.id"
              :class="[
                `col-${col.id}`,
                col.resizable ? 'resizable-th' : '',
                col.sticky === 'left' ? 'sticky-left' : '',
              ]"
              :style="widthStyle(col.id)"
              :title="col.symbol ? $t(col.labelKey) : undefined"
            >
              <span class="th-label">
                {{ col.symbol ?? $t(col.labelKey) }}
                <span v-if="col.helpKey" class="quote-help-icon" :title="$t(col.helpKey)">?</span>
              </span>
              <span v-if="col.resizable" class="col-resizer" @pointerdown="onResizeStart($event, col.id)"></span>
            </th>
            <th class="col-actions sticky-right" :style="{ width: `${ACTIONS_WIDTH}px` }">{{ $t('fieldTable.actions') }}</th>
          </tr>
        </thead>
        <tbody>
          <template v-for="{ field, idx: fIdx } in rows" :key="field.field_name + fIdx">
            <tr
              :ref="(el) => setRowRef(el, fIdx)"
              class="data-row"
              :class="{
                'common-field-row': store.isCommonField(field),
                'commented-out-row': store.getResolvedField(field).is_commented_out,
                'is-selected': selectedKey === keyOf(field),
                'is-highlighted': highlightedKey === keyOf(field),
              }"
              @click="selectedKey = keyOf(field)"
              @dragover="onDragOver"
              @dragleave="onDragLeave"
              @drop="onDrop($event, fIdx)"
            >
              <template v-for="col in visibleColumns" :key="col.id">
                <!-- ===== Field name (frozen left): drag handle + expand + badges + input ===== -->
                <td v-if="col.id === 'name'" class="col-name sticky-left">
                  <div class="field-name-cell">
                    <span
                      class="drag-handle"
                      draggable="true"
                      :title="$t('fieldTable.dragHint')"
                      @dragstart="onDragStart($event, fIdx)"
                      @dragend="onDragEnd"
                    >⋮⋮</span>
                    <button
                      type="button"
                      class="expand-btn"
                      :class="{ open: store.expandedFields.has(keyOf(field)) }"
                      :title="store.expandedFields.has(keyOf(field)) ? $t('fieldTable.collapseRow') : $t('fieldTable.expandRow')"
                      :aria-expanded="store.expandedFields.has(keyOf(field))"
                      @click.stop="store.toggleFieldExpand(keyOf(field))"
                    >
                      <svg class="expand-icon" width="10" height="10" viewBox="0 0 12 12" aria-hidden="true">
                        <path d="M4 2.5L8 6l-4 3.5z" fill="currentColor" />
                      </svg>
                    </button>
                    <span v-if="store.isCommonField(field)" class="common-badge" :title="$t('fieldTable.commonFieldHint')">C</span>
                    <span v-if="store.getResolvedField(field).is_commented_out" class="commented-badge">~</span>
                    <span v-if="store.isCommonField(field)" class="name-text" :title="field.field_name">{{ field.field_name }}</span>
                    <input
                      v-else
                      class="table-input name-input"
                      :value="field.field_name"
                      :title="field.field_name"
                      :ref="(el: any) => setFieldNameInputRef(el, fIdx)"
                      @change="handleFieldNameChange(field, ($event.target as HTMLInputElement).value)"
                    />
                  </div>
                </td>

                <!-- ===== Type ===== -->
                <td v-else-if="col.id === 'type'" class="col-type">
                  <div v-if="store.isCommonField(field)" class="cell-inline">
                    <span class="cell-text" :title="store.fieldTypeDisplay(field)">{{ store.fieldTypeDisplay(field) }}</span>
                    <span v-if="store.hasFieldOverrides(field)" class="override-badge" :title="$t('fieldTable.hasOverrides')">⚡</span>
                  </div>
                  <div v-else class="type-cell">
                    <AppSelect
                      variant="table"
                      class="unified-type-select"
                      :model-value="field.unified_type ?? ''"
                      :options="[
                        { value: '', label: $t('fieldTable.customType') },
                        ...store.unifiedTypeNames.map(name => ({ value: name, label: name })),
                      ]"
                      @update:model-value="handleUnifiedTypeChange(field, $event)"
                    />
                    <input
                      v-if="!field.unified_type"
                      class="table-input type-free-input"
                      :value="field.field_type"
                      :title="field.field_type"
                      :placeholder="$t('fieldTable.typePlaceholder')"
                      @input="store.updateFieldProp(store.currentTable!, field, 'field_type', ($event.target as HTMLInputElement).value)"
                    />
                    <span v-if="store.hasFieldOverrides(field)" class="override-badge" :title="$t('fieldTable.hasOverrides')">⚡</span>
                  </div>
                </td>

                <!-- ===== Length ===== -->
                <td v-else-if="col.id === 'length'" class="col-length">
                  <span v-if="store.isCommonField(field)" class="cell-text" :title="String(displayFieldLength(store.getResolvedField(field).field_length) || '')">{{ displayFieldLength(store.getResolvedField(field).field_length) || '-' }}</span>
                  <div v-else class="field-num-cell">
                    <input
                      v-if="!field.field_length_disabled"
                      class="table-input num-input"
                      :value="displayFieldLength(field.field_length)"
                      :placeholder="getUnifiedTypePlaceholder(field, 'length')"
                      @input="store.updateFieldProp(store.currentTable!, field, 'field_length', parseFieldLengthInput(($event.target as HTMLInputElement).value))"
                    />
                    <span v-else class="disabled-indicator" :title="$t('fieldTable.lengthDisabledHint')" @click="store.updateFieldProp(store.currentTable!, field, 'field_length_disabled', undefined)">—</span>
                    <label class="checkbox-label micro" :title="$t('fieldTable.lengthNotSetHint')">
                      <input
                        type="checkbox"
                        class="checkbox checkbox-xs"
                        :checked="!!field.field_length_disabled"
                        @change="store.updateFieldProp(store.currentTable!, field, 'field_length_disabled', ($event.target as HTMLInputElement).checked || undefined)"
                      />{{ $t('fieldTable.notSet') }}
                    </label>
                  </div>
                </td>

                <!-- ===== Scale ===== -->
                <td v-else-if="col.id === 'scale'" class="col-scale">
                  <span v-if="store.isCommonField(field)" class="cell-text" :title="String(displayFieldScale(store.getResolvedField(field).field_scale) || '')">{{ displayFieldScale(store.getResolvedField(field).field_scale) || '-' }}</span>
                  <div v-else class="field-num-cell">
                    <input
                      v-if="!field.field_scale_disabled"
                      class="table-input num-input"
                      :value="displayFieldScale(field.field_scale)"
                      :placeholder="getUnifiedTypePlaceholder(field, 'scale')"
                      @input="store.updateFieldProp(store.currentTable!, field, 'field_scale', parseFieldScaleInput(($event.target as HTMLInputElement).value))"
                    />
                    <span v-else class="disabled-indicator" :title="$t('fieldTable.scaleDisabledHint')" @click="store.updateFieldProp(store.currentTable!, field, 'field_scale_disabled', undefined)">—</span>
                    <label class="checkbox-label micro" :title="$t('fieldTable.scaleNotSetHint')">
                      <input
                        type="checkbox"
                        class="checkbox checkbox-xs"
                        :checked="!!field.field_scale_disabled"
                        @change="store.updateFieldProp(store.currentTable!, field, 'field_scale_disabled', ($event.target as HTMLInputElement).checked || undefined)"
                      />{{ $t('fieldTable.notSet') }}
                    </label>
                  </div>
                </td>

                <!-- ===== Not null ===== -->
                <td v-else-if="col.id === 'nn'" class="col-check">
                  <span v-if="store.isCommonField(field)" class="check-mark">{{ store.getResolvedField(field).not_null ? '✓' : '' }}</span>
                  <input v-else type="checkbox" class="checkbox checkbox-sm" :checked="!!field.not_null" :aria-label="$t('fieldTable.nn')" @change="store.updateFieldProp(store.currentTable!, field, 'not_null', ($event.target as HTMLInputElement).checked)">
                </td>

                <!-- ===== Primary key ===== -->
                <td v-else-if="col.id === 'pk'" class="col-check">
                  <span v-if="store.isCommonField(field)" class="check-mark">{{ store.getResolvedField(field).primary_key ? '✓' : '' }}</span>
                  <input v-else type="checkbox" class="checkbox checkbox-sm" :checked="!!field.primary_key" :aria-label="$t('fieldTable.pk')" @change="store.updateFieldProp(store.currentTable!, field, 'primary_key', ($event.target as HTMLInputElement).checked)">
                </td>

                <!-- ===== Default value (+ copy button) ===== -->
                <td v-else-if="col.id === 'default'" class="col-default">
                  <span v-if="store.isCommonField(field)" class="cell-text mono" :title="displayDefault(store.getResolvedField(field).default)">{{ displayDefault(store.getResolvedField(field).default) || '-' }}</span>
                  <div v-else class="default-cell">
                    <input
                      type="checkbox"
                      class="checkbox checkbox-sm"
                      :checked="field.default !== undefined"
                      @change="toggleHasDefault(field)"
                      :title="$t('fieldTable.hasDefault')"
                    >
                    <AppSelect
                      v-if="field.default !== undefined && getDefaultInputType(field) === 'boolean'"
                      variant="table"
                      :model-value="field.default === true ? 'TRUE' : field.default === false ? 'FALSE' : ''"
                      :options="[
                        { value: '', label: '—' },
                        { value: 'TRUE', label: 'TRUE' },
                        { value: 'FALSE', label: 'FALSE' },
                      ]"
                      @update:model-value="store.updateFieldProp(store.currentTable!, field, 'default', $event === 'TRUE' ? true : ($event === 'FALSE' ? false : undefined))"
                    />
                    <template v-else-if="field.default !== undefined">
                      <input
                        class="table-input default-input"
                        :value="displayDefault(field.default)"
                        :title="displayDefault(field.default)"
                        @input="store.updateFieldProp(store.currentTable!, field, 'default', parseDefaultInput(($event.target as HTMLInputElement).value))"
                      >
                      <button
                        v-if="displayDefault(field.default) !== ''"
                        type="button"
                        class="btn-icon default-copy"
                        :title="$t('fieldTable.copyDefault')"
                        :aria-label="$t('fieldTable.copyDefault')"
                        @click="copyDefault(field)"
                      ><CopyIcon /></button>
                    </template>
                  </div>
                </td>

                <!-- ===== Quote default ===== -->
                <td v-else-if="col.id === 'quote'" class="col-check">
                  <span v-if="store.isCommonField(field)" class="check-mark"></span>
                  <span v-else-if="field.default === undefined" class="check-mark"></span>
                  <template v-else-if="field.unified_type">
                    <span v-if="store.quoteDefaultForField(field)" class="check-mark check-mark--accent">✓</span>
                  </template>
                  <input v-else type="checkbox" class="checkbox checkbox-sm" :checked="!!field.quote_default" :aria-label="$t('fieldTable.quoteDefault')" @change="store.updateFieldProp(store.currentTable!, field, 'quote_default', ($event.target as HTMLInputElement).checked || undefined)">
                </td>

                <!-- ===== ON UPDATE ===== -->
                <td v-else-if="col.id === 'onUpdate'" class="col-on-update">
                  <span v-if="store.isCommonField(field)" class="check-mark">{{ store.getResolvedField(field).on_update_current_timestamp ? '✓' : '' }}</span>
                  <div v-else class="on-update-cell">
                    <input
                      type="checkbox"
                      class="checkbox checkbox-sm"
                      :checked="!!field.on_update_current_timestamp"
                      :aria-label="$t('fieldTable.onUpdate')"
                      @change="toggleOnUpdate(field, ($event.target as HTMLInputElement).checked)"
                    >
                    <input
                      v-if="field.on_update_current_timestamp"
                      class="table-input num-input"
                      type="number"
                      min="0"
                      max="6"
                      :value="field.on_update_current_timestamp_precision ?? ''"
                      @input="store.updateFieldProp(store.currentTable!, field, 'on_update_current_timestamp_precision', parseFieldLengthInput(($event.target as HTMLInputElement).value))"
                      :title="$t('fieldTable.onUpdatePrecisionHint')"
                      placeholder="0-6"
                    >
                  </div>
                </td>

                <!-- ===== Comment ===== -->
                <td v-else-if="col.id === 'comment'" class="col-comment">
                  <span v-if="store.isCommonField(field)" class="cell-text" :title="store.getResolvedField(field).comment || ''">{{ store.getResolvedField(field).comment || '' }}</span>
                  <FieldCommentInput
                    v-else
                    :model-value="field.comment"
                    @update:model-value="store.updateFieldProp(store.currentTable!, field, 'comment', $event, `field-comment:${field.field_name}`)"
                  />
                </td>

                <!-- ===== Commented out ===== -->
                <td v-else-if="col.id === 'removed'" class="col-check">
                  <span v-if="store.isCommonField(field)" class="check-mark">{{ store.getResolvedField(field).is_commented_out ? '✓' : '' }}</span>
                  <input v-else type="checkbox" class="checkbox checkbox-sm" :checked="!!field.is_commented_out" :aria-label="$t('fieldTable.removed')" @change="store.updateFieldProp(store.currentTable!, field, 'is_commented_out', ($event.target as HTMLInputElement).checked || undefined)">
                </td>
              </template>

              <!-- ===== Actions (frozen right) ===== -->
              <td class="col-actions sticky-right">
                <div class="row-actions">
                  <button
                    type="button"
                    class="btn-icon"
                    :disabled="fIdx === 0"
                    :title="$t('fieldTable.moveUp')"
                    :aria-label="$t('fieldTable.moveUp')"
                    @click.stop="store.moveFieldUp(store.currentTable!, fIdx)"
                  >↑</button>
                  <button
                    type="button"
                    class="btn-icon"
                    :disabled="fIdx === store.currentTable.fields.length - 1"
                    :title="$t('fieldTable.moveDown')"
                    :aria-label="$t('fieldTable.moveDown')"
                    @click.stop="store.moveFieldDown(store.currentTable!, fIdx)"
                  >↓</button>
                  <button
                    type="button"
                    class="btn-icon btn-icon--danger"
                    :title="$t('fieldTable.deleteField')"
                    :aria-label="$t('fieldTable.deleteField')"
                    @click.stop="store.deleteField(store.currentTable!, fIdx)"
                  >×</button>
                </div>
              </td>
            </tr>

            <!-- Expanded field detail: dialect cards (resolved type + overrides), comment options, comment before field -->
            <tr v-if="store.expandedFields.has(keyOf(field))" class="expand-row">
              <td :colspan="visibleColumns.length + 1" class="expand-cell">
                <div class="field-expand-content" :style="viewportWidth ? { width: `${viewportWidth}px` } : undefined">
                  <div class="expand-section">
                    <div class="expand-section-title">{{ $t('fieldTable.resolvedTypes') }}</div>
                    <div class="dialect-grid">
                      <section v-for="db in DIALECTS" :key="db" class="dialect-card">
                        <header class="dialect-card-head">
                          <span class="dialect-name">{{ dialectLabel(db) }}</span>
                          <code class="dialect-type" :title="store.getResolvedFieldTypeForDb(field, db)">{{ store.getResolvedFieldTypeForDb(field, db) }}</code>
                        </header>
                        <div v-if="!store.isCommonField(field)" class="dialect-overrides">
                          <input class="form-input" placeholder="field_type" :title="overrideText(field, db, 'field_type')" :value="overrideText(field, db, 'field_type')" @input="store.setFieldOverrideValue(field, db, 'field_type', ($event.target as HTMLInputElement).value)">
                          <input class="form-input" placeholder="field_length" :value="store.getFieldOverrideValue(field, db, 'field_length')" @input="store.setFieldOverrideValue(field, db, 'field_length', ($event.target as HTMLInputElement).value)">
                          <input class="form-input" placeholder="field_scale" :value="store.getFieldOverrideValue(field, db, 'field_scale')" @input="store.setFieldOverrideValue(field, db, 'field_scale', ($event.target as HTMLInputElement).value)">
                          <input class="form-input" placeholder="default" :title="overrideText(field, db, 'default')" :value="overrideText(field, db, 'default')" @input="store.setFieldOverrideValue(field, db, 'default', ($event.target as HTMLInputElement).value)">
                        </div>
                      </section>
                    </div>
                  </div>

                  <!-- Comment Options (option meanings) -->
                  <div class="expand-section" v-if="!store.isCommonField(field)">
                    <div class="expand-section-title">
                      <label class="comment-options-toggle">
                        <input
                          type="checkbox"
                          class="checkbox checkbox-xs"
                          :checked="!!field.comment_options_enabled"
                          @change="store.setFieldCommentOptionsEnabled(store.currentTable!, field, ($event.target as HTMLInputElement).checked)"
                        />
                        {{ $t('fieldTable.commentOptions') }}
                      </label>
                    </div>
                    <div v-if="field.comment_options_enabled" class="comment-options-body">
                      <table class="comment-options-table">
                        <thead>
                          <tr>
                            <th>{{ $t('fieldTable.commentOptionLabel') }}</th>
                            <th>{{ $t('fieldTable.commentOptionValue') }}</th>
                            <th>{{ $t('fieldTable.mysql') }}</th>
                            <th>{{ $t('fieldTable.postgresql') }}</th>
                            <th>{{ $t('fieldTable.sqlite') }}</th>
                            <th style="width:32px;"></th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr v-for="(opt, oIdx) in field.comment_options" :key="oIdx">
                            <td><input class="form-input" :value="opt.label" @input="onCommentOptionInput(field, oIdx, 'label', ($event.target as HTMLInputElement).value)" :placeholder="$t('fieldTable.commentOptionLabelPlaceholder')"></td>
                            <td><input class="form-input" :value="opt.value" @input="onCommentOptionInput(field, oIdx, 'value', ($event.target as HTMLInputElement).value)" :placeholder="$t('fieldTable.commentOptionValuePlaceholder')"></td>
                            <td><input class="form-input" :value="opt.mysql ?? ''" @input="onCommentOptionInput(field, oIdx, 'mysql', ($event.target as HTMLInputElement).value)" placeholder="0"></td>
                            <td><input class="form-input" :value="opt.postgresql ?? ''" @input="onCommentOptionInput(field, oIdx, 'postgresql', ($event.target as HTMLInputElement).value)" placeholder="FALSE"></td>
                            <td><input class="form-input" :value="opt.sqlite ?? ''" @input="onCommentOptionInput(field, oIdx, 'sqlite', ($event.target as HTMLInputElement).value)" placeholder="0"></td>
                            <td><button type="button" class="btn-icon btn-icon--danger" @click="store.removeFieldCommentOption(store.currentTable!, field, oIdx)">×</button></td>
                          </tr>
                        </tbody>
                      </table>
                      <AppButton size="sm" @click="store.addFieldCommentOption(store.currentTable!, field)">{{ $t('fieldTable.commentOptionAdd') }}</AppButton>
                      <div class="comment-options-preview">
                        <div class="resolved-type-row">
                          <span class="db-label">MySQL:</span>
                          <code>{{ commentOptionsPreview(field, 'mysql') || '-' }}</code>
                        </div>
                        <div class="resolved-type-row">
                          <span class="db-label">PostgreSQL:</span>
                          <code>{{ commentOptionsPreview(field, 'postgresql') || '-' }}</code>
                        </div>
                        <div class="resolved-type-row">
                          <span class="db-label">SQLite:</span>
                          <code>{{ commentOptionsPreview(field, 'sqlite') || '-' }}</code>
                        </div>
                      </div>
                    </div>
                  </div>

                  <!-- Comment Before Field -->
                  <div class="expand-section">
                    <div class="expand-section-title">{{ $t('fieldTable.commentBeforeField') }}</div>
                    <textarea
                      class="field-comment-editor"
                      :value="store.commentBeforeFieldText(store.currentTable!, field.field_name)"
                      @input="store.setCommentBeforeField(store.currentTable!, field.field_name, ($event.target as HTMLTextAreaElement).value)"
                      rows="2"
                      :placeholder="$t('fieldTable.commentPlaceholder')"
                    ></textarea>
                  </div>
                </div>
              </td>
            </tr>
          </template>

          <!-- Filter without matches -->
          <tr v-if="rows.length === 0 && filterText.trim()" class="empty-row">
            <td :colspan="visibleColumns.length + 1">{{ $t('fieldTable.filterEmpty') }}</td>
          </tr>

          <!-- Tail drop zone -->
          <tr
            v-if="store.currentTable.fields.length > 0 && !filterText.trim()"
            class="drop-tail-row"
            @dragover="onDropTailOver"
            @dragleave="onDropTailLeave"
            @drop="onDropTail"
          >
            <td :colspan="visibleColumns.length + 1"></td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Footer hint: only shown while the table overflows horizontally -->
    <div v-if="overflowX" class="table-foot">
      <span class="table-foot-hint"><span aria-hidden="true">↔</span>{{ $t('fieldTable.scrollHint') }}</span>
    </div>
  </div>
</template>

<style scoped>
/* ===== Toolbar ===== */
.table-toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  min-height: 46px;
  padding: 8px 12px 8px 16px;
  border-bottom: 1px solid var(--border-muted);
}

.table-title {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  font-weight: 600;
  font-size: 13px;
  white-space: nowrap;
}

.table-count {
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 500;
  color: var(--fg-subtle);
}

.table-filters {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-left: auto;
}

.table-filter {
  position: relative;
  display: inline-flex;
  align-items: center;
}

.table-filter svg {
  position: absolute;
  left: 8px;
  color: var(--fg-subtle);
  pointer-events: none;
}

.table-filter input {
  height: 28px;
  width: 168px;
  padding: 0 9px 0 28px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface);
  color: var(--fg);
  font-family: inherit;
  font-size: 12.5px;
  outline: none;
  transition: border-color 0.12s ease, box-shadow 0.12s ease;
}

.table-filter input::placeholder {
  color: var(--fg-subtle);
}

.table-filter input:hover {
  border-color: var(--border-strong);
}

.table-filter input:focus {
  border-color: var(--accent);
  box-shadow: var(--focus-ring);
}

.table-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

/* ===== Scroll area & table ===== */
.table-scroll {
  position: relative;
  overflow-x: auto;
  overflow-y: hidden;
  background: var(--surface);
}

.fields-table {
  border-collapse: separate;
  border-spacing: 0;
  /* Fixed layout: column widths come straight from the header, so drag-resizing applies immediately */
  table-layout: fixed;
  min-width: 100%;
  font-size: 12px;
}

.fields-table th {
  position: relative;
  height: 34px;
  padding: 0 10px;
  background: var(--surface-2);
  border-bottom: 1px solid var(--border);
  text-align: left;
  vertical-align: middle;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--fg-muted);
  white-space: nowrap;
  user-select: none;
}

.fields-table td {
  padding: var(--pad-cell-y) 8px;
  border-bottom: 1px solid var(--border-muted);
  vertical-align: middle;
  overflow: hidden;
}

.fields-table tbody tr.data-row {
  --row-bg: var(--surface);
}

.fields-table tbody tr.data-row:hover {
  --row-bg: var(--surface-2);
}

.fields-table tbody tr.common-field-row,
.fields-table tbody tr.common-field-row:hover {
  --row-bg: var(--accent-subtle);
}

.fields-table tbody tr.commented-out-row,
.fields-table tbody tr.commented-out-row:hover {
  --row-bg: var(--surface-3);
  color: var(--fg-subtle);
}

.fields-table tbody tr.data-row.is-selected {
  --row-bg: var(--accent-subtle-2);
}

/* Brief flash when jumping here from global search */
.fields-table tbody tr.data-row.is-highlighted {
  --row-bg: var(--accent-subtle);
  box-shadow: inset 0 0 0 1px var(--accent-border);
}

.fields-table tbody tr.data-row {
  background: var(--row-bg);
  cursor: default;
  transition: background 0.1s ease;
}

/* Frozen columns: opaque cell background follows the row state */
.sticky-left {
  position: sticky;
  left: 0;
  z-index: 2;
}

.sticky-right {
  position: sticky;
  right: 0;
  z-index: 2;
}

.fields-table th.sticky-left,
.fields-table th.sticky-right {
  z-index: 3;
  background: var(--surface-2);
}

.fields-table td.sticky-left,
.fields-table td.sticky-right {
  background: var(--row-bg, var(--surface));
}

/* Scroll shadows: hint that content continues under the frozen columns */
.table-scroll.is-scrolled-left th.sticky-left,
.table-scroll.is-scrolled-left td.sticky-left {
  box-shadow: 8px 0 10px -8px color-mix(in srgb, var(--fg) 24%, transparent);
}

.table-scroll.is-scrolled-right th.sticky-right,
.table-scroll.is-scrolled-right td.sticky-right {
  box-shadow: -8px 0 10px -8px color-mix(in srgb, var(--fg) 24%, transparent);
}

/* Selection marker on the frozen name column */
.fields-table tbody tr.data-row.is-selected td.sticky-left {
  box-shadow: inset 2px 0 0 var(--accent);
}

/* ===== Header details ===== */
.th-label {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
}

.col-nn .th-label,
.col-pk .th-label,
.col-quote .th-label,
.col-removed .th-label,
.col-actions .th-label {
  display: flex;
  justify-content: center;
}

.fields-table th.col-check,
.fields-table td.col-check {
  text-align: center;
  padding-left: 4px;
  padding-right: 4px;
}

.fields-table th.col-nn,
.fields-table th.col-pk,
.fields-table th.col-quote,
.fields-table th.col-removed {
  text-align: center;
}

.fields-table th.col-actions {
  text-align: center;
}

/* ===== Cell contents ===== */
.cell-text {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cell-text.mono {
  font-family: var(--font-mono);
  font-size: 11.5px;
}

.cell-inline {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}

.field-name-cell {
  display: flex;
  align-items: center;
  gap: 3px;
  min-width: 0;
}

.drag-handle {
  flex: none;
  color: var(--border-strong);
  font-size: 13px;
  letter-spacing: -2px;
  line-height: 1;
  cursor: grab;
  user-select: none;
  padding: 2px 1px;
  transition: color 0.12s ease;
}

.data-row:hover .drag-handle {
  color: var(--fg-subtle);
}

.drag-handle:hover {
  color: var(--fg-muted);
}

.expand-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 18px;
  height: 18px;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--fg-subtle);
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease;
}

.expand-btn:hover {
  background: var(--surface-3);
  color: var(--fg);
}

.expand-btn:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}

.expand-icon {
  transition: transform 0.12s ease;
}

.expand-btn.open .expand-icon {
  transform: rotate(90deg);
}

.name-input {
  flex: 1 1 auto;
  min-width: 0;
  font-family: var(--font-mono);
  font-size: 12px;
  font-weight: 500;
}

.name-text {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--font-mono);
  font-size: 12px;
  font-weight: 500;
}

/* Type cell: unified type select + custom input */
.type-cell {
  display: flex;
  gap: 4px;
  align-items: center;
  min-width: 0;
}

.unified-type-select {
  flex: 0 1 108px;
  min-width: 0;
}

.type-free-input {
  flex: 1 1 60px;
  min-width: 0;
}

.override-badge {
  font-size: 11px;
  cursor: help;
  flex-shrink: 0;
  line-height: 1;
}

.field-num-cell {
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
}

.num-input {
  width: 40px;
  flex: none;
  text-align: center;
  font-family: var(--font-mono);
  font-size: 11.5px;
}

/* "Not set" placeholder takes the same box as the number input, so the checkbox keeps one vertical line across rows */
.field-num-cell .disabled-indicator {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: var(--control-h-sm);
  flex: none;
  line-height: 1;
}

.default-cell {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}

.default-input {
  flex: 1 1 auto;
  min-width: 0;
  font-family: var(--font-mono);
  font-size: 11.5px;
}

.default-copy {
  flex: none;
  width: 20px;
  height: 20px;
  opacity: 0;
  transition: opacity 0.12s ease, background 0.12s ease, color 0.12s ease;
}

.default-cell:hover .default-copy,
.default-copy:focus-visible {
  opacity: 1;
}

.on-update-cell {
  display: flex;
  align-items: center;
  gap: 4px;
}

.check-mark {
  color: var(--fg-muted);
  font-size: 12px;
}

.check-mark--accent {
  color: var(--accent);
}

/* Row actions: quiet icon buttons, delete turns red on hover */
.row-actions {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 1px;
}

.row-actions .btn-icon {
  font-size: 13px;
  line-height: 1;
}

.btn-icon--danger:hover:not(:disabled) {
  background: var(--danger-subtle);
  color: var(--danger);
}

/* ===== Drag-and-drop ===== */
.row-dragging {
  opacity: 0.4;
}

.drag-over-row > td {
  box-shadow: inset 0 2px 0 var(--accent);
}

.drop-tail-row {
  height: 8px;
}

.drop-tail-row td {
  padding: 0 !important;
  border-bottom: none;
  background: var(--surface);
}

.drop-tail-row.drag-over-tail {
  box-shadow: inset 0 2px 0 var(--accent);
}

.empty-row td {
  padding: 22px 12px;
  text-align: center;
  color: var(--fg-subtle);
  font-size: 12px;
}

/* ===== Expanded row ===== */
.expand-row td.expand-cell {
  padding: 0;
  background: var(--surface-2);
  border-bottom: 1px solid var(--border);
}

.field-expand-content {
  position: sticky;
  left: 0;
  box-sizing: border-box;
  padding: 14px 16px 16px;
}

.expand-section {
  margin-bottom: 14px;
}

.expand-section:last-child {
  margin-bottom: 0;
}

.expand-section-title {
  margin-bottom: 8px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--fg-muted);
}

.dialect-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}

.dialect-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  padding: 10px 12px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
}

.dialect-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}

.dialect-name {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--fg-muted);
  white-space: nowrap;
}

.dialect-type {
  min-width: 0;
  max-width: 62%;
  padding: 2px 6px;
  border-radius: var(--radius-sm);
  background: var(--accent-subtle);
  color: var(--fg);
  font-family: var(--font-mono);
  font-size: 11.5px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.dialect-overrides {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}

.dialect-overrides .form-input {
  width: 100%;
  min-width: 0;
  height: 26px;
  padding: 0 8px;
  font-size: 11.5px;
}

/* ===== Comment options ===== */
.comment-options-toggle {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  user-select: none;
  text-transform: none;
  letter-spacing: 0;
}

.comment-options-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
  align-items: flex-start;
}

.comment-options-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}

.comment-options-table th {
  padding: 2px 4px;
  text-align: left;
  font-weight: 600;
  font-size: 11px;
  color: var(--fg-muted);
}

.comment-options-table td {
  padding: 2px 4px;
}

.comment-options-table .form-input {
  width: 100%;
  height: 26px;
  padding: 0 8px;
  font-size: 12px;
}

.comment-options-preview {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 2px;
}

.resolved-type-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
}

.resolved-type-row code {
  padding: 2px 6px;
  border-radius: var(--radius-sm);
  background: var(--accent-subtle);
  color: var(--fg);
  font-family: var(--font-mono);
  font-size: 11px;
}

.db-label {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--fg-subtle);
}

/* ===== Footer hint ===== */
.table-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 7px 14px;
  border-top: 1px solid var(--border-muted);
  background: var(--surface);
  font-size: 11.5px;
  color: var(--fg-subtle);
}

.table-foot-hint {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--accent);
  font-weight: 500;
}
</style>