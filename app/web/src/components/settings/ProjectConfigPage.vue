<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useEditorStore } from '@/stores/editor'
import type { ProjectConfigSubTab } from '@/types/settings'
import PageTabs from '@/components/ui/PageTabs.vue'
import ProjectInfoPanel from './sections/ProjectInfoPanel.vue'
import CommonUsedFieldsPanel from './sections/CommonUsedFieldsPanel.vue'
import UnifiedTypesPanel from './sections/UnifiedTypesPanel.vue'
import LogicalDeletePanel from './sections/LogicalDeletePanel.vue'
import DialectConfigPanel from './sections/DialectConfigPanel.vue'
import DatabaseDefaultsPanel from './sections/database-defaults/DatabaseDefaultsPanel.vue'
import DdlOptionsPanel from './sections/DdlOptionsPanel.vue'
import InitialDataOptionsPanel from './sections/InitialDataOptionsPanel.vue'
import TypeCasePanel from './sections/TypeCasePanel.vue'
import GlobalPrePostSqlPanel from './sections/GlobalPrePostSqlPanel.vue'

const store = useEditorStore()
const { t } = useI18n()

const subTabs: readonly ProjectConfigSubTab[] = ['project', 'general', 'dialect']

const activeSubTab = ref<ProjectConfigSubTab>('project')

// Switch to “Project Info” when entered by clicking the menu bar title; immediate also covers the first mount and repeated clicks after mounting
watch(() => store.projectInfoTabRequest, (pending) => {
  if (!pending) return
  activeSubTab.value = 'project'
  store.consumeProjectInfoTabRequest()
}, { immediate: true })

// Validation issue links request a specific sub-tab (e.g. common.json -> General Config)
watch(() => store.projectConfigSubTabRequest, (pending) => {
  if (!pending) return
  activeSubTab.value = pending
  store.consumeProjectConfigSubTabRequest()
}, { immediate: true })

const subTabOptions = computed(() =>
  subTabs.map(tab => ({ value: tab, label: t(`settings.subTabs.${tab}`) })),
)
</script>

<template>
  <!-- ===== Project settings page: four sub-tabs ===== -->
  <div v-if="store.commonConfig" class="pcfg-page">
    <div class="pcfg-tabs">
      <PageTabs v-model="activeSubTab" :options="subTabOptions" />
    </div>

    <div class="pcfg-body">
      <!-- Project info -->
      <template v-if="activeSubTab === 'project'">
        <ProjectInfoPanel />
      </template>

      <!-- General configuration -->
      <template v-else-if="activeSubTab === 'general'">
        <div class="pcfg-group">
          <div class="pcfg-group-title">{{ $t('settings.groups.commonFields') }}</div>
          <CommonUsedFieldsPanel />
        </div>
        <div class="pcfg-group">
          <div class="pcfg-group-title">{{ $t('settings.groups.unifiedTypes') }}</div>
          <UnifiedTypesPanel />
        </div>
        <div class="pcfg-group">
          <div class="pcfg-group-title">{{ $t('settings.groups.logicalDelete') }}</div>
          <LogicalDeletePanel />
        </div>
      </template>

      <!-- Dialect configuration -->
      <template v-else>
        <div class="pcfg-group">
          <div class="pcfg-group-title">{{ $t('settings.groups.dialect') }}</div>
          <DialectConfigPanel />
          <DatabaseDefaultsPanel />
        </div>
        <div class="pcfg-group">
          <div class="pcfg-group-title">{{ $t('settings.groups.generatePrefs') }}</div>
          <DdlOptionsPanel />
          <InitialDataOptionsPanel />
          <TypeCasePanel />
          <GlobalPrePostSqlPanel />
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
/* Same page shell as version management: the tab bar is pinned on top, only the panel area scrolls */
.pcfg-page {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

/* Shared tab bar spec with version management: 12px top, 16px sides, no extra bottom margin (the body already pads) */
.pcfg-tabs {
  flex: none;
  padding: 12px 16px 0;
}

.pcfg-tabs .page-tabs {
  margin-bottom: 0;
}

.pcfg-body {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
  padding: 16px;
}

/* Group subheadings: purely visual separation, adds no click level */
.pcfg-group-title {
  font-size: 11px;
  font-weight: 600;
  color: var(--fg-subtle);
  letter-spacing: .06em;
  margin: 0 0 10px;
}

.pcfg-group + .pcfg-group {
  margin-top: 4px;
}
</style>
