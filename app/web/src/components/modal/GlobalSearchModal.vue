<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useEditorStore } from '@/stores/editor'
import SearchIcon from '@/components/icon/SearchIcon.vue'
import HighlightText from '@/components/common/HighlightText.vue'
import { useEscClose } from '@/composables/useEscClose'
import {
  searchProject,
  type ConfigSearchTarget,
  type GlobalSearchHit,
  type GlobalSearchKind,
} from 'schema-editor-core/core/search/global-search'
import { buildGlobalSearchConfigEntries } from '@/utils/global-search-config'
import type { ProjectConfigSubTab } from '@/types/settings'

const store = useEditorStore()
const { t } = useI18n()

const query = ref('')
const inputRef = ref<HTMLInputElement | null>(null)
const listRef = ref<HTMLElement | null>(null)
const activeIndex = ref(0)

const visible = computed(() => store.showGlobalSearch)
const trimmedQuery = computed(() => query.value.trim())

const configEntries = computed(() => {
  if (!store.projectOpened || !store.commonConfig) return []
  return buildGlobalSearchConfigEntries({
    common: store.commonConfig,
    schemas: store.schemas,
    initialDataMap: store.initialDataMap,
    enabledDialects: store.enabledDialects,
    defaultDialect: store.defaultDialect,
    t: (key, params) => t(key, params ?? {}),
  })
})

const response = computed(() => {
  if (!store.projectOpened || !trimmedQuery.value) return { hits: [], total: 0 }
  return searchProject(
    {
      common: store.commonConfig,
      schemas: store.schemas,
      initialData: store.initialDataMap,
      configEntries: configEntries.value,
    },
    query.value,
  )
})

const GROUP_ORDER: GlobalSearchKind[] = [
  'schema',
  'table',
  'field',
  'index',
  'initialDataRow',
  'commonField',
  'unifiedType',
  'config',
]

// Group hits by kind in fixed display order; flat index keeps keyboard navigation in sync with the visual order
const grouped = computed(() => {
  const buckets = new Map<GlobalSearchKind, GlobalSearchHit[]>()
  for (const hit of response.value.hits) {
    const bucket = buckets.get(hit.kind)
    if (bucket) bucket.push(hit)
    else buckets.set(hit.kind, [hit])
  }
  let flatIndex = 0
  return GROUP_ORDER.filter(kind => buckets.has(kind)).map(kind => ({
    kind,
    entries: buckets.get(kind)!.map(hit => ({ hit, index: flatIndex++ })),
  }))
})

const flatHits = computed(() => grouped.value.flatMap(group => group.entries.map(entry => entry.hit)))
const truncated = computed(() => response.value.hits.length < response.value.total)

useEscClose(visible, () => store.closeGlobalSearch())

watch(visible, async (open) => {
  if (!open) return
  query.value = ''
  activeIndex.value = 0
  await nextTick()
  inputRef.value?.focus()
}, { immediate: true })

watch(trimmedQuery, () => {
  activeIndex.value = 0
  void nextTick(() => {
    if (listRef.value) listRef.value.scrollTop = 0
  })
})

watch(() => flatHits.value.length, (count) => {
  if (activeIndex.value >= count) activeIndex.value = Math.max(0, count - 1)
})

function displayName(hit: GlobalSearchHit): string {
  if (hit.kind === 'index' && !hit.name) return t('globalSearch.unnamedIndex')
  return hit.name
}

function moveActive(step: number) {
  const count = flatHits.value.length
  if (!count) return
  activeIndex.value = (activeIndex.value + step + count) % count
  void nextTick(() => {
    const el = listRef.value?.querySelector(`[data-search-index="${activeIndex.value}"]`)
    el?.scrollIntoView({ block: 'nearest' })
  })
}

function openHit(hit: GlobalSearchHit) {
  switch (hit.kind) {
    case 'schema':
      store.selectSchemaOnly(hit.schemaIdx)
      store.selectSettingsTab('structure')
      break
    case 'table':
      store.requestTableEditorTab('structure')
      store.selectTable(hit.schemaIdx, hit.tableIdx)
      store.selectSettingsTab('structure')
      break
    case 'field':
      store.requestTableEditorTab('structure')
      store.selectTable(hit.schemaIdx, hit.tableIdx)
      store.requestSearchFocus({
        kind: 'field',
        schemaName: hit.schemaName,
        tableName: hit.tableName,
        rowIdx: hit.fieldIdx,
      })
      store.selectSettingsTab('structure')
      break
    case 'index':
      store.requestTableEditorTab('structure')
      store.selectTable(hit.schemaIdx, hit.tableIdx)
      store.requestSearchFocus({
        kind: 'index',
        schemaName: hit.schemaName,
        tableName: hit.tableName,
        rowIdx: hit.indexIdx,
      })
      store.selectSettingsTab('structure')
      break
    case 'initialDataRow':
      store.requestTableEditorTab('initial-data')
      store.selectTable(hit.schemaIdx, hit.tableIdx)
      store.requestSearchFocus({
        kind: 'initialRow',
        schemaName: hit.schemaName,
        tableName: hit.tableName,
        rowIdx: hit.rowIdx,
      })
      store.selectSettingsTab('structure')
      break
    case 'commonField':
    case 'unifiedType':
      store.openProjectConfigSubTab('general')
      break
    case 'config':
      openConfigTarget(hit.target)
      break
  }
  store.closeGlobalSearch()
}

function openConfigTarget(target: ConfigSearchTarget) {
  if (target.kind === 'projectConfig') {
    store.openProjectConfigSubTab(target.tab as ProjectConfigSubTab)
  } else if (target.kind === 'schema') {
    store.selectSchemaOnly(target.schemaIdx)
    store.selectSettingsTab('structure')
  } else {
    if (target.tab === 'initial-data') store.requestTableEditorTab('initial-data')
    else store.requestTableEditorTab('structure')
    store.selectTable(target.schemaIdx, target.tableIdx)
    store.selectSettingsTab('structure')
  }
}

function onInputKeydown(e: KeyboardEvent) {
  if (e.isComposing) return
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    moveActive(1)
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    moveActive(-1)
  } else if (e.key === 'Enter') {
    e.preventDefault()
    const hit = flatHits.value[activeIndex.value]
    if (hit) openHit(hit)
  }
}
</script>

<template>
  <div v-if="visible" class="gs-overlay" @click.self="store.closeGlobalSearch()">
    <div class="gs-panel" role="dialog" aria-modal="true" :aria-label="$t('globalSearch.title')">
      <div class="gs-search-row">
        <span class="gs-search-icon"><SearchIcon /></span>
        <input
          ref="inputRef"
          v-model="query"
          class="gs-input"
          type="text"
          spellcheck="false"
          autocomplete="off"
          :placeholder="$t('globalSearch.placeholder')"
          :aria-label="$t('globalSearch.placeholder')"
          @keydown="onInputKeydown"
        />
        <button
          type="button"
          class="gs-close"
          :title="$t('globalSearch.close')"
          :aria-label="$t('globalSearch.close')"
          @click="store.closeGlobalSearch()"
        >&times;</button>
      </div>

      <div v-if="!trimmedQuery" class="gs-empty">{{ $t('globalSearch.hint') }}</div>
      <div v-else-if="flatHits.length === 0" class="gs-empty">{{ $t('globalSearch.noResults', { query: trimmedQuery }) }}</div>
      <div v-else ref="listRef" class="gs-results">
        <section v-for="group in grouped" :key="group.kind" class="gs-group">
          <div class="gs-group-title">
            <span>{{ $t(`globalSearch.groups.${group.kind}`) }}</span>
            <span class="gs-group-count">{{ group.entries.length }}</span>
          </div>
          <button
            v-for="entry in group.entries"
            :key="entry.hit.id"
            type="button"
            class="gs-item"
            :class="{ active: entry.index === activeIndex }"
            :data-search-index="entry.index"
            @mouseenter="activeIndex = entry.index"
            @click="openHit(entry.hit)"
          >
            <span class="gs-item-head">
              <span class="gs-item-name">
                <span v-if="entry.hit.kind === 'initialDataRow'" class="gs-row-num">#{{ entry.hit.rowIdx + 1 }}</span>
                <HighlightText :text="displayName(entry.hit)" :query="query" />
              </span>
              <span v-if="entry.hit.path" class="gs-item-path" :class="{ 'is-text': entry.hit.kind === 'config' }">{{ entry.hit.path }}</span>
            </span>
            <span v-if="entry.hit.comment || entry.hit.detail" class="gs-item-sub">
              <span v-if="entry.hit.comment" class="gs-item-comment">
                <HighlightText :text="entry.hit.comment" :query="query" />
              </span>
              <span v-if="entry.hit.detail" class="gs-item-detail">
                <HighlightText :text="entry.hit.detail" :query="query" />
              </span>
            </span>
          </button>
        </section>
        <div v-if="truncated" class="gs-truncated">
          {{ $t('globalSearch.truncated', { n: response.hits.length, total: response.total }) }}
        </div>
      </div>

      <footer class="gs-footer">
        <span>{{ $t('globalSearch.footer') }}</span>
        <span v-if="flatHits.length" class="gs-count">
          {{ $t('globalSearch.count', { n: response.total }) }}
        </span>
      </footer>
    </div>
  </div>
</template>

<style scoped>
.gs-overlay {
  position: fixed;
  inset: 0;
  z-index: 1200;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding: 9vh 24px 24px;
  background: var(--overlay-bg);
  backdrop-filter: blur(3px);
  animation: gs-fade 0.15s ease;
}

@keyframes gs-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}

.gs-panel {
  width: 100%;
  max-width: 720px;
  max-height: 76vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-lg);
  animation: gs-pop 0.18s cubic-bezier(0.16, 1, 0.3, 1);
}

@keyframes gs-pop {
  from {
    opacity: 0;
    transform: translateY(-6px) scale(0.985);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

.gs-search-row {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 12px 14px;
  border-bottom: 1px solid var(--border);
}

.gs-search-icon {
  display: inline-flex;
  flex: none;
  color: var(--fg-subtle);
}

.gs-input {
  flex: 1;
  min-width: 0;
  border: none;
  outline: none;
  background: transparent;
  color: var(--fg);
  font: inherit;
  font-size: 14px;
}

.gs-input::placeholder {
  color: var(--fg-subtle);
}

.gs-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 24px;
  height: 24px;
  padding: 0;
  border: none;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--fg-subtle);
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
}

.gs-close:hover {
  background: var(--surface-3);
  color: var(--fg);
}

.gs-empty {
  padding: 34px 20px;
  color: var(--fg-subtle);
  font-size: 12.5px;
  line-height: 1.6;
  text-align: center;
}

.gs-results {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 6px 8px 8px;
}

.gs-group + .gs-group {
  margin-top: 4px;
}

.gs-group-title {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 8px 4px;
  color: var(--fg-subtle);
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  user-select: none;
}

.gs-group-count {
  min-width: 14px;
  padding: 0 5px;
  border-radius: var(--radius-pill);
  background: var(--surface-3);
  font-size: 10px;
  line-height: 16px;
  text-align: center;
  letter-spacing: normal;
}

.gs-item {
  display: flex;
  flex-direction: column;
  gap: 2px;
  width: 100%;
  padding: 6px 8px;
  border: none;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--fg);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.gs-item.active {
  background: var(--accent-subtle);
}

.gs-item-head {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}

.gs-item-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12.5px;
  font-weight: 500;
}

.gs-row-num {
  margin-right: 4px;
  color: var(--fg-subtle);
  font-family: var(--font-mono);
  font-size: 10.5px;
  font-weight: 500;
}

.gs-item-path {
  flex: none;
  margin-left: auto;
  max-width: 45%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--fg-subtle);
  font-family: var(--font-mono);
  font-size: 10.5px;
}

.gs-item-path.is-text {
  font-family: inherit;
  font-size: 11px;
}

.gs-item.active .gs-item-path {
  color: var(--fg-muted);
}

.gs-item-sub {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
  color: var(--fg-muted);
  font-size: 11.5px;
  line-height: 1.45;
}

.gs-item-comment {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.gs-item-detail {
  flex: none;
  max-width: 45%;
  margin-left: auto;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--fg-subtle);
  font-family: var(--font-mono);
  font-size: 10.5px;
}

.gs-item-comment + .gs-item-detail {
  margin-left: 0;
}

.gs-truncated {
  padding: 8px 8px 4px;
  color: var(--fg-subtle);
  font-size: 11px;
  text-align: center;
}

.gs-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 7px 14px;
  border-top: 1px solid var(--border);
  background: var(--surface-2);
  color: var(--fg-subtle);
  font-size: 11px;
  white-space: nowrap;
}

.gs-count {
  flex: none;
}
</style>