<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Index } from 'schema-editor-core/types/schema'
import { useEditorStore } from '@/stores/editor'
import AppSelect from '@/components/ui/AppSelect.vue'
import AppButton from '@/components/ui/AppButton.vue'
import { useColumnResize } from '@/composables/useColumnResize'
import IndexColumnsEditor from './IndexColumnsEditor.vue'
import type { SqlDialect } from 'schema-editor-core/utils/sql-generator/shared'
import { getTableColumnNames } from 'schema-editor-core/utils/sql-generator/shared'
import { resolveDialectOverride } from 'schema-editor-core/utils/dialect-resolver'
import { buildMysqlActiveExpression, mergeLogicalDelete, resolveIndexLogicalDelete, resolveLogicalDeletePredicate } from 'schema-editor-core/utils/logical-delete'
import { resolveIndexWhere } from 'schema-editor-core/utils/index-where'
import { isColumnDragging } from '@/utils/column-drag-flag'

const store = useEditorStore()
const { t } = useI18n()

function indexOverrideType(index: Index, db: SqlDialect): string {
  const value = store.getIndexOverrideValue(index, db, 'type')
  return typeof value === 'string' ? value : ''
}

/** Text shown in an override input (empty string when unset) */
function overrideText(index: Index, db: SqlDialect, key: string): string {
  const value = store.getIndexOverrideValue(index, db, key)
  return value === '' || value == null ? '' : String(value)
}

// Resizable columns: widths reuse the last adjustment (default width if never adjusted)
const { widthStyle, onResizeStart } = useColumnResize('schema-editor.indexTableColWidths', [
  { key: 'name', min: 240, defaultWidth: 320 },
  { key: 'type', min: 92, defaultWidth: 100 },
  { key: 'columns', min: 250, defaultWidth: 290 },
  { key: 'comment', min: 120, defaultWidth: 160 },
])

const availableFieldNames = computed(() => {
  if (!store.currentTable) return []
  return store.currentTable.fields.map(f => f.field_name)
})

// ===== Horizontal scroll state =====
const scroller = ref<HTMLElement | null>(null)
const canScrollLeft = ref(false)
const canScrollRight = ref(false)
/** Visible viewport width; expanded detail rows are clamped to it so they never hide behind horizontal scroll */
const viewportWidth = ref(0)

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

onBeforeUnmount(() => resizeObserver?.disconnect())

watch(() => [store.currentTable?.indexes.length, store.expandedIndexes.size], () => {
  void nextTick(updateScrollState)
})

function indexKeyOf(index: Index, iIdx: number): string {
  return store.indexKey(store.currentSchema!, store.currentTable!, index, iIdx)
}

// ===== Global search jump highlight =====
const highlightedIdx = ref<number | null>(null)
let highlightTimer: ReturnType<typeof setTimeout> | null = null
const rowRefs: (HTMLElement | null)[] = []

function setRowRef(el: unknown, idx: number) {
  rowRefs[idx] = el as HTMLElement | null
}

watch(
  () => store.searchFocusTarget,
  async (target) => {
    if (!target || target.kind !== 'index') return
    const schema = store.currentSchema
    const table = store.currentTable
    if (!schema || !table || schema.schema !== target.schemaName || table.name !== target.tableName) return
    if (!table.indexes[target.rowIdx]) {
      store.clearSearchFocus(target.nonce)
      return
    }
    highlightedIdx.value = target.rowIdx
    await nextTick()
    rowRefs[target.rowIdx]?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    if (highlightTimer) clearTimeout(highlightTimer)
    highlightTimer = setTimeout(() => { highlightedIdx.value = null }, 2000)
    store.clearSearchFocus(target.nonce)
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  if (highlightTimer) clearTimeout(highlightTimer)
  rowRefs.length = 0
})

// ===== Logical delete awareness =====

/** Project-level logical delete field (used as a placeholder hint for index-level overrides) */
const projectDeleteField = computed(() => store.getLogicalDelete().field ?? '')

/** Effective project-level "not deleted" predicate (placeholder hint for the index-level predicate override) */
const projectPredicateHint = computed(() => {
  const cfg = store.getLogicalDelete()
  const field = (cfg.field ?? '').trim()
  return field ? resolveLogicalDeletePredicate(field, cfg) : ''
})

function updateIndex(index: Index, patch: Partial<Index>, key?: string) {
  if (store.currentTable) store.updateIndex(store.currentTable, index, patch, key)
}

function setActiveOnly(index: Index, val: boolean) {
  updateIndex(index, { active_only: val ? true : undefined })
}

/** Whether this index is unique under any dialect (plain indexes have no uniqueness conflict, so no toggle is provided) */
function isUniqueIndex(index: Index): boolean {
  return (
    index.type === 'unique' ||
    index.mysql?.type === 'unique' ||
    index.postgresql?.type === 'unique' ||
    index.sqlite?.type === 'unique'
  )
}

/** Index-level override value (an empty string means inheriting the project-level value) */
function ldOverrideValue(index: Index, key: 'field' | 'predicate' | 'mysql_strategy' | 'mode'): string {
  return (index.logical_delete?.[key] as string) ?? ''
}

function setLdOverride(index: Index, key: 'field' | 'predicate' | 'mysql_strategy' | 'mode', val: string) {
  const trimmed = val.trim()
  const next = { ...index.logical_delete }
  if (trimmed) (next as Record<string, unknown>)[key] = trimmed
  else delete next[key]
  updateIndex(index, { logical_delete: Object.keys(next).length ? next : undefined }, `logical-delete:${key}`)
}

/**
 * Resolved effect preview: MySQL shows the index column form, PostgreSQL / SQLite show the WHERE condition.
 * When not in effect, the specific fallback reason is given (silent fallback is the hardest to debug, so each case is stated explicitly).
 */
function ldEffect(index: Index, dialect: SqlDialect): string {
  const table = store.currentTable
  if (!table) return '-'
  // PostgreSQL / SQLite: the effective WHERE merges the explicit `where` predicate with the logical-delete predicate;
  // show it whenever either one is present, otherwise fall through to the logical-delete status messages below
  if (dialect !== 'mysql') {
    const where = resolveIndexWhere(index, table, dialect, store.commonConfig)
    if (where) return `WHERE ${where}`
  }
  const cfg = mergeLogicalDelete(index, store.commonConfig)
  if (cfg.enabled !== true) return t('indexTable.ldNotEnabled')
  const field = (cfg.field ?? '').trim()
  if (!field) return t('indexTable.ldNoField')
  if (!getTableColumnNames(table, store.commonConfig).includes(field)) {
    return t('indexTable.ldFieldMissing', { field })
  }
  if (index.active_only !== true) return t('indexTable.notApplied')
  if (resolveDialectOverride(index, dialect, 'type', index.type) !== 'unique') {
    return t('indexTable.ldNotUnique')
  }
  const resolved = resolveIndexLogicalDelete(index, table, dialect, store.commonConfig)
  if (!resolved) return t('indexTable.notApplied')
  if (dialect === 'mysql') {
    if (resolved.mysqlStrategy === 'functional') {
      return index.columns.map(c => `(${buildMysqlActiveExpression(c.name, resolved.field)})`).join(', ')
    }
    return [...index.columns.map(c => c.name), resolved.field].map(c => `\`${c}\``).join(', ')
  }
  return `WHERE ${resolved.predicate}`
}

// Index names use a three-part "{pre} + core name + {post}" scheme: users only fill in the middle core part,
// and the prefix/suffix placeholders are expanded automatically per dialect and index type when generating SQL; both can be toggled freely by clicking the badges.
const PRE = '{pre}'
const POST = '{post}'

// Pre/post affixes are enabled by default for new (unnamed) indexes; for existing names they are inferred from whether the placeholder is present
function hasPre(index: Index): boolean {
  const name = index.name
  if (name == null) return true
  return name.startsWith(PRE)
}

function hasPost(index: Index): boolean {
  const name = index.name
  if (name == null) return true
  return name.endsWith(POST)
}

// Strip the leading/trailing placeholders from the stored full name to get the editable core name
function getIndexCore(index: Index): string {
  let name = index.name ?? ''
  if (name.startsWith(PRE)) name = name.slice(PRE.length)
  if (name.endsWith(POST)) name = name.slice(0, name.length - POST.length)
  return name
}

// Rebuild the full name from the pre/post toggle states
function composeIndexName(core: string, pre: boolean, post: boolean): string {
  return `${pre ? PRE : ''}${core}${post ? POST : ''}`
}

// Preserve the current pre/post toggle states when writing back the core name
function setIndexCore(index: Index, core: string) {
  updateIndex(index, { name: composeIndexName(core, hasPre(index), hasPost(index)) })
}

// Click badge: toggle whether the prefix / suffix is added automatically
function togglePre(index: Index) {
  updateIndex(index, { name: composeIndexName(getIndexCore(index), !hasPre(index), hasPost(index)) }, 'name-pre')
}

function togglePost(index: Index) {
  updateIndex(index, { name: composeIndexName(getIndexCore(index), hasPre(index), !hasPost(index)) }, 'name-post')
}

/** When "custom name" is unchecked, the default index name is used (the underlying field use_default_name has the opposite semantics, hence the inversion here) */
function isDefaultName(index: Index): boolean {
  return index.use_default_name === true
}

function toggleCustomName(index: Index, custom: boolean) {
  updateIndex(index, { use_default_name: custom ? undefined : true })
}

// ===== Drag-and-drop for Indexes =====
const dragIndexIdx = ref(-1)

function onDragStart(e: DragEvent, idx: number) {
  dragIndexIdx.value = idx
  if (e.dataTransfer) {
    e.dataTransfer.effectAllowed = 'move'
  }
  const tr = (e.currentTarget as HTMLElement).closest('tr')
  tr?.classList.add('row-dragging')
}

function onDragOver(e: DragEvent) {
  // Ignore row-level drag highlight while dragging an index column item
  if (isColumnDragging.value) return
  e.preventDefault()
  if (e.dataTransfer) {
    e.dataTransfer.dropEffect = 'move'
  }
  ;(e.currentTarget as HTMLElement)?.classList.add('drag-over-row')
}

function onDragLeave(e: DragEvent) {
  if (isColumnDragging.value) return
  ;(e.currentTarget as HTMLElement)?.classList.remove('drag-over-row')
}

function onDrop(e: DragEvent, toIdx: number) {
  if (isColumnDragging.value) return
  e.preventDefault()
  ;(e.currentTarget as HTMLElement)?.classList.remove('drag-over-row')
  const fromIdx = dragIndexIdx.value
  dragIndexIdx.value = -1
  if (fromIdx < 0 || fromIdx === toIdx || !store.currentTable) return
  store.moveIndex(store.currentTable, fromIdx, toIdx)
}

function onDragEnd(e: DragEvent) {
  const tr = (e.currentTarget as HTMLElement).closest('tr')
  tr?.classList.remove('row-dragging')
  document.querySelectorAll('.drag-over-row, .drag-over-tail').forEach(el => el.classList.remove('drag-over-row', 'drag-over-tail'))
  dragIndexIdx.value = -1
}

function onDropTailOver(e: DragEvent) {
  if (isColumnDragging.value) return
  e.preventDefault()
  if (e.dataTransfer) {
    e.dataTransfer.dropEffect = 'move'
  }
  ;(e.currentTarget as HTMLElement)?.classList.add('drag-over-tail')
}

function onDropTailLeave(e: DragEvent) {
  if (isColumnDragging.value) return
  ;(e.currentTarget as HTMLElement)?.classList.remove('drag-over-tail')
}

function onDropTail(e: DragEvent) {
  if (isColumnDragging.value) return
  e.preventDefault()
  ;(e.currentTarget as HTMLElement)?.classList.remove('drag-over-tail')
  const fromIdx = dragIndexIdx.value
  dragIndexIdx.value = -1
  if (fromIdx < 0 || !store.currentTable) return
  const arr = store.currentTable.indexes
  if (fromIdx === arr.length - 1) return
  store.moveIndex(store.currentTable, fromIdx, arr.length)
}

const overrideTypeOptions = computed(() => [
  { value: '', label: t('indexTable.typeSelect') },
  { value: 'index', label: 'index' },
  { value: 'unique', label: 'unique' },
])
</script>

<template>
  <div class="section-card" v-if="store.currentTable">
    <div class="section-header">
      <span>{{ $t('indexTable.indexes') }}</span>
      <span class="badge">{{ store.currentTable.indexes.length }}</span>
      <AppButton class="header-add" size="sm" variant="primary" @click="store.addIndex(store.currentTable!)">{{ $t('indexTable.addIndex') }}</AppButton>
    </div>
    <div
      ref="scroller"
      class="index-scroll"
      :class="{ 'is-scrolled-left': canScrollLeft, 'is-scrolled-right': canScrollRight }"
      @scroll.passive="updateScrollState"
    >
      <table class="indexes-table" v-if="store.currentTable.indexes.length > 0">
        <thead>
          <tr>
            <th class="col-lead"></th>
            <th class="resizable-th" :style="widthStyle('name')">
              {{ $t('indexTable.name') }}
              <span class="col-resizer" @pointerdown="onResizeStart($event, 'name')"></span>
            </th>
            <th class="resizable-th" :style="widthStyle('type')">
              {{ $t('indexTable.type') }}
              <span class="col-resizer" @pointerdown="onResizeStart($event, 'type')"></span>
            </th>
            <th class="resizable-th" :style="widthStyle('columns')">
              {{ $t('indexTable.columns') }}
              <span class="col-resizer" @pointerdown="onResizeStart($event, 'columns')"></span>
            </th>
            <th style="width:84px;">{{ $t('indexTable.using') }}</th>
            <th class="resizable-th" :style="widthStyle('comment')">
              {{ $t('indexTable.comment') }}
              <span class="col-resizer" @pointerdown="onResizeStart($event, 'comment')"></span>
            </th>
            <th class="col-active" style="width:64px;" :title="$t('indexTable.activeOnlyTip')">{{ $t('indexTable.activeOnlyShort') }}</th>
            <th class="col-actions sticky-right" style="width:84px;">{{ $t('indexTable.actions') }}</th>
          </tr>
        </thead>
        <tbody>
          <template v-for="(index, iIdx) in store.currentTable.indexes" :key="iIdx">
            <tr
              :ref="(el) => setRowRef(el, iIdx)"
              class="data-row"
              :class="{ 'index-expanded': store.expandedIndexes.has(indexKeyOf(index, iIdx)), 'is-highlighted': highlightedIdx === iIdx }"
              @dragover="onDragOver"
              @dragleave="onDragLeave"
              @drop="onDrop($event, iIdx)"
            >
              <td class="col-lead">
                <span
                  class="drag-handle"
                  draggable="true"
                  :title="$t('commonConfig.dragToSort')"
                  @dragstart="onDragStart($event, iIdx)"
                  @dragend="onDragEnd"
                >⋮⋮</span>
                <button
                  type="button"
                  class="expand-btn"
                  :class="{ open: store.expandedIndexes.has(indexKeyOf(index, iIdx)) }"
                  :aria-expanded="store.expandedIndexes.has(indexKeyOf(index, iIdx))"
                  :title="store.expandedIndexes.has(indexKeyOf(index, iIdx)) ? $t('fieldTable.collapseRow') : $t('fieldTable.expandRow')"
                  @click="store.toggleIndexExpand(indexKeyOf(index, iIdx))"
                >
                  <svg class="expand-icon" width="10" height="10" viewBox="0 0 12 12" aria-hidden="true">
                    <path d="M4 2.5L8 6l-4 3.5z" fill="currentColor" />
                  </svg>
                </button>
              </td>
              <td class="col-name">
                <div class="index-name-group">
                  <label class="index-name-custom" :title="$t('indexTable.customNameTip')">
                    <input type="checkbox" class="checkbox checkbox-xs" :checked="!isDefaultName(index)" @change="toggleCustomName(index, ($event.target as HTMLInputElement).checked)">
                    <span>{{ $t('indexTable.customName') }}</span>
                    <span v-if="isDefaultName(index)" class="auto-name">{{ $t('indexTable.autoGeneratedName') }}</span>
                  </label>
                  <button
                    type="button"
                    class="index-name-affix"
                    :class="{ 'is-active': hasPre(index) }"
                    :title="$t('indexTable.preAffixTip')"
                    v-if="!isDefaultName(index)"
                    @click="togglePre(index)"
                  >{pre}</button>
                  <input
                    class="table-input index-name-core"
                    :value="getIndexCore(index)"
                    @input="setIndexCore(index, ($event.target as HTMLInputElement).value)"
                    :placeholder="isDefaultName(index) ? '' : $t('indexTable.namePlaceholder')"
                    v-if="!isDefaultName(index)"
                  >
                  <button
                    type="button"
                    class="index-name-affix"
                    :class="{ 'is-active': hasPost(index) }"
                    :title="$t('indexTable.postAffixTip')"
                    v-if="!isDefaultName(index)"
                    @click="togglePost(index)"
                  >{post}</button>
                </div>
              </td>
              <td class="col-type">
                <AppSelect
                  variant="table"
                  class="type-select"
                  :model-value="index.type"
                  :options="[
                    { value: 'index', label: 'index' },
                    { value: 'unique', label: 'unique' },
                  ]"
                  @update:model-value="updateIndex(index, { type: $event })"
                />
              </td>
              <td class="col-columns">
                <IndexColumnsEditor :model-value="index.columns" :available-fields="availableFieldNames" @update:model-value="updateIndex(index, { columns: $event })" />
              </td>
              <td class="col-using">
                <input class="table-input using-input" :value="index.using" @input="updateIndex(index, { using: ($event.target as HTMLInputElement).value })">
              </td>
              <td class="col-comment">
                <input class="table-input" :value="index.comment" @input="updateIndex(index, { comment: ($event.target as HTMLInputElement).value })" :placeholder="$t('indexTable.commentPlaceholder')">
              </td>
              <td class="col-active">
                <!-- Logical delete awareness toggle: only unique indexes can be checked; exposed inline to avoid omissions -->
                <label v-if="isUniqueIndex(index)" class="ld-cell" :title="$t('indexTable.activeOnlyTip')">
                  <input type="checkbox" class="checkbox checkbox-sm" :checked="index.active_only === true" @change="setActiveOnly(index, ($event.target as HTMLInputElement).checked)">
                </label>
                <span v-else class="ld-na">-</span>
              </td>
              <td class="col-actions sticky-right">
                <div class="row-actions">
                  <button type="button" class="btn-icon" :disabled="iIdx === 0" :title="$t('commonConfig.moveUp')" :aria-label="$t('commonConfig.moveUp')" @click="store.moveIndexUp(store.currentTable!, iIdx)">↑</button>
                  <button type="button" class="btn-icon" :disabled="iIdx === store.currentTable!.indexes.length - 1" :title="$t('commonConfig.moveDown')" :aria-label="$t('commonConfig.moveDown')" @click="store.moveIndexDown(store.currentTable!, iIdx)">↓</button>
                  <button type="button" class="btn-icon btn-icon--danger" :title="$t('indexTable.deleteIndex')" :aria-label="$t('indexTable.deleteIndex')" @click="store.deleteIndex(store.currentTable!, iIdx)">×</button>
                </div>
              </td>
            </tr>
            <!-- Expanded Index Detail -->
            <tr v-if="store.expandedIndexes.has(indexKeyOf(index, iIdx))" class="expand-row">
              <td colspan="8" class="expand-cell">
                <div class="field-expand-content" :style="viewportWidth ? { width: `${viewportWidth}px` } : undefined">
                  <!-- Resolved name preview -->
                  <div class="expand-section">
                    <div class="expand-section-title">{{ $t('indexTable.resolvedName') }}</div>
                    <div class="resolved-list">
                      <div class="resolved-type-row">
                        <span class="db-label">MySQL</span>
                        <code>{{ store.getResolvedIndexNameForDb(index, store.currentTable!, 'mysql') }}</code>
                      </div>
                      <div class="resolved-type-row">
                        <span class="db-label">PostgreSQL</span>
                        <code>{{ store.getResolvedIndexNameForDb(index, store.currentTable!, 'postgresql') }}</code>
                      </div>
                      <div class="resolved-type-row">
                        <span class="db-label">SQLite</span>
                        <code>{{ store.getResolvedIndexNameForDb(index, store.currentTable!, 'sqlite') }}</code>
                      </div>
                    </div>
                  </div>
                  <div class="expand-section">
                    <div class="expand-section-title">{{ $t('indexTable.indexOverrides') }}</div>
                    <div class="dialect-grid">
                      <section class="dialect-card">
                        <header class="dialect-card-head">
                          <span class="dialect-name">MySQL</span>
                        </header>
                        <div class="dialect-overrides dialect-overrides--stack">
                          <AppSelect
                            variant="table"
                            :model-value="indexOverrideType(index, 'mysql')"
                            :options="overrideTypeOptions"
                            @update:model-value="store.setIndexOverrideValue(index, 'mysql', 'type', $event)"
                          />
                          <input class="form-input" placeholder="name" :disabled="isDefaultName(index)" :value="overrideText(index, 'mysql', 'name')" @input="store.setIndexOverrideValue(index, 'mysql', 'name', ($event.target as HTMLInputElement).value)">
                          <input class="form-input" placeholder="using" :value="overrideText(index, 'mysql', 'using')" @input="store.setIndexOverrideValue(index, 'mysql', 'using', ($event.target as HTMLInputElement).value)">
                        </div>
                      </section>
                      <section class="dialect-card">
                        <header class="dialect-card-head">
                          <span class="dialect-name">PostgreSQL</span>
                        </header>
                        <div class="dialect-overrides dialect-overrides--stack">
                          <AppSelect
                            variant="table"
                            :model-value="indexOverrideType(index, 'postgresql')"
                            :options="overrideTypeOptions"
                            @update:model-value="store.setIndexOverrideValue(index, 'postgresql', 'type', $event)"
                          />
                          <input class="form-input" placeholder="name" :disabled="isDefaultName(index)" :value="overrideText(index, 'postgresql', 'name')" @input="store.setIndexOverrideValue(index, 'postgresql', 'name', ($event.target as HTMLInputElement).value)">
                          <input class="form-input" placeholder="where" :title="$t('indexTable.whereTip') + (overrideText(index, 'postgresql', 'where') ? `：${overrideText(index, 'postgresql', 'where')}` : '')" :value="overrideText(index, 'postgresql', 'where')" @input="store.setIndexOverrideValue(index, 'postgresql', 'where', ($event.target as HTMLInputElement).value)">
                        </div>
                      </section>
                      <section class="dialect-card">
                        <header class="dialect-card-head">
                          <span class="dialect-name">SQLite</span>
                        </header>
                        <div class="dialect-overrides dialect-overrides--stack">
                          <AppSelect
                            variant="table"
                            :model-value="indexOverrideType(index, 'sqlite')"
                            :options="overrideTypeOptions"
                            @update:model-value="store.setIndexOverrideValue(index, 'sqlite', 'type', $event)"
                          />
                          <input class="form-input" placeholder="name" :disabled="isDefaultName(index)" :value="overrideText(index, 'sqlite', 'name')" @input="store.setIndexOverrideValue(index, 'sqlite', 'name', ($event.target as HTMLInputElement).value)">
                          <input class="form-input" placeholder="where" :title="$t('indexTable.whereTip') + (overrideText(index, 'sqlite', 'where') ? `：${overrideText(index, 'sqlite', 'where')}` : '')" :value="overrideText(index, 'sqlite', 'where')" @input="store.setIndexOverrideValue(index, 'sqlite', 'where', ($event.target as HTMLInputElement).value)">
                        </div>
                      </section>
                    </div>
                  </div>
                  <div class="expand-section">
                    <div class="expand-section-title">{{ $t('indexTable.logicalDelete') }}</div>
                    <label class="index-name-custom ld-toggle" :title="$t('indexTable.activeOnlyTip')">
                      <input type="checkbox" class="checkbox checkbox-sm" :checked="index.active_only === true" @change="setActiveOnly(index, ($event.target as HTMLInputElement).checked)">
                      <span>{{ $t('indexTable.activeOnly') }}</span>
                    </label>
                    <div class="ld-override-grid">
                      <input
                        class="form-input"
                        :placeholder="$t('indexTable.overrideField') + (projectDeleteField ? `：${projectDeleteField}` : '')"
                        :value="ldOverrideValue(index, 'field')"
                        @input="setLdOverride(index, 'field', ($event.target as HTMLInputElement).value)"
                      >
                      <AppSelect
                        :model-value="ldOverrideValue(index, 'mode')"
                        :title="$t('logicalDelete.modeTip')"
                        :options="[
                          { value: '', label: $t('indexTable.overrideMode') + $t('indexTable.inherit') },
                          { value: 'timestamp', label: $t('logicalDelete.modeTimestamp') },
                          { value: 'flag', label: $t('logicalDelete.modeFlag') },
                          { value: 'custom', label: $t('logicalDelete.modeCustom') },
                        ]"
                        @update:model-value="setLdOverride(index, 'mode', $event)"
                      />
                      <input
                        class="form-input"
                        :placeholder="$t('indexTable.overridePredicate') + (projectPredicateHint ? `：${projectPredicateHint}` : '')"
                        :value="ldOverrideValue(index, 'predicate')"
                        @input="setLdOverride(index, 'predicate', ($event.target as HTMLInputElement).value)"
                      >
                      <AppSelect
                        :model-value="ldOverrideValue(index, 'mysql_strategy')"
                        :options="[
                          { value: '', label: $t('indexTable.overrideStrategy') + $t('indexTable.inherit') },
                          { value: 'functional', label: $t('logicalDelete.functional') },
                          { value: 'timestamp_union', label: $t('logicalDelete.timestampUnion') },
                        ]"
                        @update:model-value="setLdOverride(index, 'mysql_strategy', $event)"
                      />
                    </div>
                    <div class="resolved-list">
                      <div class="resolved-type-row">
                        <span class="db-label">MySQL</span>
                        <code>{{ ldEffect(index, 'mysql') }}</code>
                      </div>
                      <div class="resolved-type-row">
                        <span class="db-label">PostgreSQL</span>
                        <code>{{ ldEffect(index, 'postgresql') }}</code>
                      </div>
                      <div class="resolved-type-row">
                        <span class="db-label">SQLite</span>
                        <code>{{ ldEffect(index, 'sqlite') }}</code>
                      </div>
                    </div>
                  </div>
                  <div class="expand-section">
                    <div class="expand-section-title">{{ $t('indexTable.preComment') }}</div>
                    <input class="form-input pre-comment" :value="index.pre_comment" @input="updateIndex(index, { pre_comment: ($event.target as HTMLInputElement).value })" :placeholder="$t('indexTable.preCommentPlaceholder')">
                  </div>
                </div>
              </td>
            </tr>
          </template>
          <!-- Tail drop zone -->
          <tr
            v-if="store.currentTable.indexes.length > 0"
            class="drop-tail-row"
            @dragover="onDropTailOver"
            @dragleave="onDropTailLeave"
            @drop="onDropTail"
          >
            <td :colspan="8"></td>
          </tr>
        </tbody>
      </table>
      <div v-else class="index-empty">
        {{ $t('indexTable.empty') }}
      </div>
    </div>
  </div>
</template>

<style scoped>
.header-add {
  margin-left: auto;
}

.index-scroll {
  overflow-x: auto;
  overflow-y: hidden;
  background: var(--surface);
}

.indexes-table {
  border-collapse: separate;
  border-spacing: 0;
  /* Fixed layout: column widths are fully determined by the header widths, so narrowing by dragging takes effect immediately */
  table-layout: fixed;
  min-width: 1080px;
  font-size: 12px;
}

.indexes-table th {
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

.indexes-table td {
  padding: var(--pad-cell-y) 8px;
  border-bottom: 1px solid var(--border-muted);
  vertical-align: middle;
  overflow: hidden;
}

.indexes-table tbody tr.data-row {
  --row-bg: var(--surface);
  background: var(--row-bg);
  transition: background 0.1s ease;
}

.indexes-table tbody tr.data-row:hover,
.indexes-table tbody tr.data-row.index-expanded {
  --row-bg: var(--surface-2);
}

/* Brief flash when jumping here from global search */
.indexes-table tbody tr.data-row.is-highlighted {
  --row-bg: var(--accent-subtle);
  box-shadow: inset 0 0 0 1px var(--accent-border);
}

.indexes-table th.col-lead {
  width: 46px;
}

.indexes-table th.col-actions {
  text-align: center;
}

.indexes-table th.col-active {
  text-align: center;
}

/* Frozen actions column */
.sticky-right {
  position: sticky;
  right: 0;
  z-index: 2;
}

.indexes-table th.sticky-right {
  z-index: 3;
  background: var(--surface-2);
}

.indexes-table td.sticky-right {
  background: var(--row-bg, var(--surface));
}

.index-scroll.is-scrolled-right th.sticky-right,
.index-scroll.is-scrolled-right td.sticky-right {
  box-shadow: -8px 0 10px -8px color-mix(in srgb, var(--fg) 24%, transparent);
}

/* Lead cell: drag handle + expand toggle */
.col-lead {
  padding-left: 10px !important;
  padding-right: 2px !important;
  white-space: nowrap;
}

.drag-handle {
  display: inline-block;
  vertical-align: middle;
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

.expand-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  vertical-align: middle;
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

/* Three-part index name input: "custom name" checkbox + {pre} badge + core name + {post} badge (always a single line) */
.index-name-group {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}

/* "Custom name" checkbox: when unchecked, naming is left to the database / generator defaults */
.index-name-custom {
  display: flex;
  align-items: center;
  gap: 3px;
  font-size: 11px;
  color: var(--fg-subtle);
  cursor: pointer;
  user-select: none;
  white-space: nowrap;
}

.index-name-custom input {
  margin: 0;
  cursor: pointer;
}

.auto-name {
  color: var(--fg-muted);
  font-style: italic;
}

.index-name-affix {
  flex: none;
  padding: 2px 6px;
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  color: var(--fg-subtle);
  border: 1px dashed var(--border-strong);
  font-size: 11px;
  font-family: var(--font-mono);
  white-space: nowrap;
  cursor: pointer;
  user-select: none;
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease, opacity 0.15s ease;
  opacity: 0.65;
}

.index-name-affix:hover {
  border-color: var(--accent);
  color: var(--accent);
  opacity: 1;
}

/* Enabled state (solid accent): the corresponding pre/post affix is added automatically; the disabled state is a gray dashed border */
.index-name-affix.is-active {
  background: var(--accent-subtle);
  color: var(--accent);
  border-style: solid;
  border-color: var(--accent);
  opacity: 1;
}

/* Overrides width:100% from .table-input so the input does not take a whole line in the flex row and push {post} onto the next line */
.index-name-core {
  flex: 1 1 auto;
  width: auto;
  min-width: 70px;
  font-family: var(--font-mono);
  font-size: 12px;
}

.index-name-core:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.type-select {
  width: 100%;
}

.using-input {
  font-family: var(--font-mono);
  font-size: 11.5px;
}

/* Inline logical-delete toggle */
.ld-cell {
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.ld-cell input {
  margin: 0;
  cursor: pointer;
}

.ld-na {
  display: block;
  text-align: center;
  color: var(--fg-subtle);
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

.index-empty {
  padding: 18px 14px;
  color: var(--fg-subtle);
  font-size: 12px;
  text-align: center;
}

/* Drag-and-drop sorting styles */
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

/* ===== Expanded detail ===== */
.expand-row td.expand-cell {
  padding: 0;
  background: var(--surface-2);
  border-bottom: 1px solid var(--border);
  overflow: visible;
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

.resolved-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.resolved-type-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.resolved-type-row code {
  padding: 2px 6px;
  border-radius: var(--radius-sm);
  background: var(--accent-subtle);
  color: var(--fg);
  font-family: var(--font-mono);
  font-size: 11px;
  word-break: break-all;
}

.db-label {
  min-width: 78px;
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--fg-subtle);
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
}

.dialect-name {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--fg-muted);
}

.dialect-overrides {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}

.dialect-overrides--stack {
  grid-template-columns: minmax(0, 1fr);
}

.dialect-overrides .form-input {
  width: 100%;
  min-width: 0;
  height: 26px;
  padding: 0 8px;
  font-size: 11.5px;
}

.dialect-overrides :deep(.se-select-trigger) {
  width: 100%;
  height: 26px;
  border-color: var(--border);
  background: var(--surface);
  font-size: 11.5px;
}

.ld-toggle {
  margin-bottom: 6px;
  font-size: 12px;
  color: var(--fg);
}

.ld-override-grid {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin: 6px 0 8px;
}

.ld-override-grid .form-input {
  flex: 1 1 150px;
  min-width: 120px;
  height: 28px;
  font-size: 12px;
}

.ld-override-grid :deep(.se-select-trigger) {
  flex: 1 1 220px;
  height: 28px;
}

.pre-comment {
  width: 100%;
  height: 28px;
  font-size: 12px;
}
</style>