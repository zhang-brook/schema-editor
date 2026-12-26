<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useEditorStore } from '@/stores/editor'
import { useEnabledDialect } from '@/composables/useEnabledDialect'
import SegmentedSwitch from '@/components/ui/SegmentedSwitch.vue'
import CopyIcon from '@/components/icon/CopyIcon.vue'
import { generateTableMySQL } from 'schema-editor-core/utils/sql-generator/mysql'
import { generateTablePostgreSQL } from 'schema-editor-core/utils/sql-generator/postgresql'
import { generateTableSQLite } from 'schema-editor-core/utils/sql-generator/sqlite'
import { tokenizeSql } from '@/utils/sql-highlight'

const props = defineProps<{
  /** When true the dock folds into a narrow rail on the right edge */
  collapsed: boolean
}>()

const emit = defineEmits<{
  toggle: []
}>()

const store = useEditorStore()
const { t } = useI18n()
const { dialectOptions, activeDialect } = useEnabledDialect()

const previewSql = computed(() => {
  const table = store.currentTable
  if (!table) return ''
  const schema = store.currentSchema

  if (activeDialect.value === 'mysql') {
    return generateTableMySQL(table, store.commonConfig)
  }
  else if (activeDialect.value === 'postgresql') {
    const schemaName = schema?.schema || 'public'
    return generateTablePostgreSQL(table, schemaName, store.commonConfig)
  }
  else if (activeDialect.value === 'sqlite') {
    return generateTableSQLite(table, store.commonConfig)
  }
  return ''
})

const tokens = computed(() => tokenizeSql(previewSql.value))

// Word wrap is opt-in: long statements scroll horizontally by default, wrapping is remembered per user
const SQL_WRAP_KEY = 'schema-editor.sqlWrap'
const wordWrap = ref(localStorage.getItem(SQL_WRAP_KEY) === '1')

function toggleWordWrap() {
  wordWrap.value = !wordWrap.value
  localStorage.setItem(SQL_WRAP_KEY, wordWrap.value ? '1' : '0')
}

function copyToClipboard() {
  navigator.clipboard.writeText(previewSql.value).then(() => {
    store.showToast(t('toast.sqlCopied'))
  })
}
</script>

<template>
  <!-- SQL preview dock: docked to the right of the structure workspace, collapsible into a rail -->
  <aside class="sql-dock" :class="{ 'is-collapsed': props.collapsed }" v-if="store.currentTable">
    <!-- Collapsed rail -->
    <button
      v-if="props.collapsed"
      type="button"
      class="dock-rail"
      :title="t('sqlPreview.expand')"
      :aria-label="t('sqlPreview.expand')"
      :aria-expanded="false"
      @click="emit('toggle')"
    >
      <svg class="dock-rail-chevron" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
        <path d="M7.5 2.5 4 6l3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
      <span class="dock-rail-label">SQL</span>
    </button>

    <!-- Expanded panel -->
    <template v-else>
      <header class="dock-head">
        <span class="dock-title">{{ $t('sqlPreview.title') }}</span>
        <div class="dock-tools">
          <SegmentedSwitch v-model="activeDialect" :options="dialectOptions" />
          <button
            type="button"
            class="btn-icon wrap-toggle"
            :class="{ active: wordWrap }"
            :title="$t('sqlPreview.wordWrap')"
            :aria-label="$t('sqlPreview.wordWrap')"
            :aria-pressed="wordWrap"
            @click="toggleWordWrap"
          >
            <svg width="13" height="13" viewBox="0 0 14 14" aria-hidden="true">
              <path d="M2 3.5h10M2 7h8.5a2.25 2.25 0 0 1 0 4.5H6.8m0 0 1.8-1.6M6.8 11.5l1.8 1.6M2 11.5h2.6"
                fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </button>
          <button
            type="button"
            class="btn-icon"
            :title="$t('sqlPreview.copyTitle')"
            :aria-label="$t('sqlPreview.copy')"
            @click="copyToClipboard"
          >
            <CopyIcon />
          </button>
          <button
            type="button"
            class="btn-icon"
            :title="$t('sqlPreview.collapse')"
            :aria-label="$t('sqlPreview.collapse')"
            :aria-expanded="true"
            @click="emit('toggle')"
          >
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
              <path d="M4.5 2.5 8 6l-3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </button>
        </div>
      </header>
      <div class="dock-body">
        <pre class="sql-code" :class="{ 'is-wrap': wordWrap }"><code><span v-for="(tok, i) in tokens" :key="i" :class="tok.kind === 'plain' ? undefined : `sql-${tok.kind}`">{{ tok.text }}</span></code></pre>
      </div>
    </template>
  </aside>
</template>

<style scoped>
.sql-dock {
  display: flex;
  flex-direction: column;
  flex: none;
  width: var(--sql-dock-width, 420px);
  min-width: 0;
  min-height: 0;
  background: var(--surface);
  border-left: 1px solid var(--border);
}

.sql-dock.is-collapsed {
  width: 34px;
}

/* Collapsed rail: vertical "SQL" label, click to reopen */
.dock-rail {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 100%;
  padding: 12px 0;
  border: none;
  background: var(--surface-2);
  color: var(--fg-muted);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.08em;
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease;
}

.dock-rail:hover {
  background: var(--surface-3);
  color: var(--fg);
}

.dock-rail:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}

.dock-rail-label {
  writing-mode: vertical-rl;
  text-orientation: mixed;
}

/* Header: title + dialect switch + actions */
.dock-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 8px;
  min-height: 44px;
  padding: 7px 10px 7px 14px;
  border-bottom: 1px solid var(--border-muted);
  background: var(--surface);
}

.dock-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--fg);
  white-space: nowrap;
}

.dock-tools {
  display: flex;
  align-items: center;
  gap: 2px;
  margin-left: auto;
}

.wrap-toggle.active {
  background: var(--accent-subtle);
  color: var(--accent);
}

.dock-body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  background: var(--code-bg);
  /* The settings shell disables selection globally; the SQL body opts back in so text can be selected and copied by hand */
  user-select: text;
  cursor: text;
}

.sql-code {
  margin: 0;
  padding: 14px 16px;
  min-height: 100%;
  box-sizing: border-box;
  background: var(--code-bg);
  color: var(--code-fg);
  font-family: var(--font-mono);
  font-size: 12px;
  line-height: 1.65;
  /* Default: no wrapping — long statements scroll horizontally inside the dock body */
  white-space: pre;
  overflow-wrap: normal;
  width: max-content;
  min-width: 100%;
}

/* Opt-in word wrap: long statements wrap inside the narrow dock */
.sql-code.is-wrap {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  width: auto;
}

/* Syntax colours come from the active theme's code tokens */
.sql-keyword { color: var(--code-keyword); }
.sql-type { color: var(--code-type); }
.sql-string { color: var(--code-string); }
.sql-number { color: var(--code-number); }
.sql-comment { color: var(--code-comment); font-style: italic; }
</style>