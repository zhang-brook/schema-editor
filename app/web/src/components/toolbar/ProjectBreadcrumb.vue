<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useEditorStore } from '@/stores/editor'

/** Location trail in the top bar: project / schema / table (or the current settings page) */
const store = useEditorStore()
const { t } = useI18n()

const projectLabel = computed(() => store.projectName.trim() || t('toolbar.untitledProject'))

/** The table trail only applies to the structure page; the other pages show their own name */
const inStructure = computed(() => store.settingsTab === 'structure')
const schemaName = computed(() => (inStructure.value ? (store.currentSchema?.schema ?? '') : ''))
const tableName = computed(() => (inStructure.value ? (store.currentTable?.name ?? '') : ''))
const pageLabel = computed(() => (inStructure.value ? '' : t(`settings.tabs.${store.settingsTab}`)))
</script>

<template>
  <nav v-if="store.projectOpened" class="crumb" :aria-label="$t('toolbar.breadcrumb')">
    <button
      type="button"
      class="crumb-project"
      :class="{ active: inStructure && !schemaName && !tableName }"
      :title="$t('toolbar.projectInfoHint')"
      @click="store.openProjectInfoSettings()"
    >{{ projectLabel }}</button>

    <template v-if="schemaName">
      <span class="crumb-sep" aria-hidden="true">/</span>
      <span class="crumb-schema">{{ schemaName }}</span>
    </template>

    <template v-if="tableName">
      <span class="crumb-sep" aria-hidden="true">/</span>
      <span class="crumb-current">{{ tableName }}</span>
    </template>

    <template v-if="pageLabel">
      <span class="crumb-sep" aria-hidden="true">/</span>
      <span class="crumb-current crumb-current--page">{{ pageLabel }}</span>
    </template>
  </nav>
</template>

<style scoped>
.crumb {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  margin-left: 10px;
  font-size: 12.5px;
  color: var(--fg-muted);
  white-space: nowrap;
}

.crumb-project {
  padding: 2px 4px;
  border: none;
  border-bottom: 1px dashed transparent;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--fg-muted);
  font-family: inherit;
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  overflow: hidden;
  text-overflow: ellipsis;
  transition: color 0.12s ease, border-color 0.12s ease;
}

.crumb-project:hover {
  color: var(--accent);
  border-bottom-color: var(--accent-border);
}

.crumb-project.active {
  color: var(--fg);
}

.crumb-sep {
  color: var(--fg-subtle);
  user-select: none;
}

.crumb-schema {
  font-family: var(--font-mono);
  font-size: 12px;
}

.crumb-current {
  color: var(--fg);
  font-family: var(--font-mono);
  font-size: 12px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
}

.crumb-current--page {
  font-family: inherit;
  font-size: 12.5px;
}
</style>