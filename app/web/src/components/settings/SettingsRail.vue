<script setup lang="ts">
import type { Component } from 'vue'
import { useEditorStore } from '@/stores/editor'
import type { SettingsTab } from '@/types/settings'
import StructureIcon from '@/components/icon/StructureIcon.vue'
import VersionIcon from '@/components/icon/VersionIcon.vue'
import SettingsIcon from '@/components/icon/SettingsIcon.vue'

const store = useEditorStore()

// Array order is the display order of the pages
const tabs: { id: SettingsTab; icon: Component; labelKey: string }[] = [
  { id: 'structure', icon: StructureIcon, labelKey: 'toolbar.navStructure' },
  { id: 'version', icon: VersionIcon, labelKey: 'toolbar.navVersion' },
  { id: 'project', icon: SettingsIcon, labelKey: 'toolbar.navProject' },
]
</script>

<template>
  <nav class="ps-rail" :aria-label="$t('settings.title')">
    <button
      v-for="tab in tabs"
      :key="tab.id"
      type="button"
      class="ps-rail-item"
      :class="{ active: store.settingsTab === tab.id }"
      :title="$t(`settings.tabs.${tab.id}`)"
      :aria-current="store.settingsTab === tab.id ? 'page' : undefined"
      @click="store.selectSettingsTab(tab.id)"
    >
      <span class="ps-rail-icon"><component :is="tab.icon" /></span>
      <span class="ps-rail-label">{{ $t(tab.labelKey) }}</span>
    </button>
  </nav>
</template>

<style scoped>
/* Icon rail: the primary page switcher on the far left */
.ps-rail {
  width: 58px;
  min-width: 58px;
  background: var(--surface);
  border-right: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 10px 0;
  gap: 4px;
  user-select: none;
}

.ps-rail-item {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  width: 46px;
  padding: 8px 0 6px;
  border: none;
  border-radius: var(--radius);
  background: transparent;
  color: var(--fg-subtle);
  font-family: inherit;
  font-size: 10.5px;
  line-height: 1.2;
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease;
}

.ps-rail-item:hover {
  background: var(--surface-3);
  color: var(--fg);
}

.ps-rail-item:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}

.ps-rail-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 18px;
}

.ps-rail-item.active {
  color: var(--accent);
  background: var(--accent-subtle);
  font-weight: 600;
}

.ps-rail-item.active::before {
  content: '';
  position: absolute;
  left: -6px;
  top: 10px;
  bottom: 10px;
  width: 2px;
  border-radius: 2px;
  background: var(--accent);
}

.ps-rail-label {
  white-space: nowrap;
}
</style>