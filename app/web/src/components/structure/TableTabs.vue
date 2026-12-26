<script setup lang="ts">
import { useTableTabs } from '@/composables/useTableTabs'

const { openTabs, isActive, activate, close } = useTableTabs()
</script>

<template>
  <!-- Open tables: click to switch, × to close; takes no space when there are no tabs -->
  <div v-if="openTabs.length" class="table-tabs" role="tablist">
    <div
      v-for="tab in openTabs"
      :key="`${tab.schema.schema}.${tab.table.name}`"
      class="table-tab"
      :class="{ active: isActive(tab) }"
      role="tab"
      :aria-selected="isActive(tab)"
      :title="`${tab.schema.schema}.${tab.table.name}`"
      @click="activate(tab)"
    >
      <span class="table-tab-dot" aria-hidden="true"></span>
      <span class="table-tab-name">{{ tab.table.name }}</span>
      <button
        type="button"
        class="table-tab-close"
        :title="$t('structureTabs.close')"
        :aria-label="$t('structureTabs.close')"
        @click.stop="close(tab)"
      >&times;</button>
    </div>
  </div>
</template>

<style scoped>
.table-tabs {
  display: flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
  padding: 7px 12px 0;
  background: var(--canvas);
  border-bottom: 1px solid var(--border);
  overflow-x: auto;
  scrollbar-width: none;
}

.table-tabs::-webkit-scrollbar {
  display: none;
}

.table-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 220px;
  height: 30px;
  padding: 0 6px 0 11px;
  border: 1px solid transparent;
  border-bottom: none;
  border-radius: var(--radius) var(--radius) 0 0;
  font-size: 12px;
  color: var(--fg-muted);
  cursor: pointer;
  white-space: nowrap;
  user-select: none;
  position: relative;
  top: 1px;
  transition: background 0.12s ease, color 0.12s ease;
}

.table-tab:hover {
  background: var(--surface-3);
  color: var(--fg);
}

.table-tab.active {
  background: var(--surface);
  border-color: var(--border);
  color: var(--fg);
  font-weight: 600;
}

.table-tab.active::after {
  /* Cover the bar's bottom border under the active tab so it merges with the page */
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: -1px;
  height: 1px;
  background: var(--surface);
}

.table-tab-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--fg-subtle);
  flex: none;
}

.table-tab.active .table-tab-dot {
  background: var(--accent);
}

.table-tab-name {
  overflow: hidden;
  text-overflow: ellipsis;
}

.table-tab-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 18px;
  height: 18px;
  padding: 0;
  border: none;
  border-radius: var(--radius-sm);
  background: transparent;
  font-family: inherit;
  font-size: 14px;
  line-height: 1;
  color: var(--fg-subtle);
  cursor: pointer;
  opacity: 0;
  transition: opacity 0.12s ease, background 0.12s ease, color 0.12s ease;
}

.table-tab:hover .table-tab-close,
.table-tab.active .table-tab-close,
.table-tab-close:focus-visible {
  opacity: 0.8;
}

.table-tab-close:hover {
  opacity: 1;
  background: var(--surface-3);
  color: var(--fg);
}
</style>