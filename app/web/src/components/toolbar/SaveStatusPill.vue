<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { PopoverRoot, PopoverTrigger, PopoverPortal, PopoverContent } from 'reka-ui'
import { useEditorStore } from '@/stores/editor'
import AppSwitch from '@/components/ui/AppSwitch.vue'

/**
 * Save status pill in the top bar. Shows the current save state and opens the
 * save settings popover (real-time save / sync SQL) on click.
 */
const store = useEditorStore()
const { t } = useI18n()

/** Pill state: error > saving > dirty > saved */
const state = computed<'error' | 'saving' | 'dirty' | 'saved'>(() => {
  const save = store.saveState
  if (save.error) return 'error'
  if (save.saving) return 'saving'
  if (save.dirty) return 'dirty'
  return 'saved'
})

const label = computed(() => {
  const save = store.saveState
  if (state.value === 'saving') return t('toolbar.saving')
  if (state.value === 'error') return t('toolbar.saveFailed')
  if (state.value === 'dirty') return t('toolbar.unsaved', { n: save.pendingFiles })
  return t('toolbar.saved')
})

/** Git repository projects are saved by committing, so the automatic switches are locked off */
const lockedByGit = computed(() => !!store.gitRepo)
const autoSaveOn = computed(() => !lockedByGit.value && store.autoSaveEnabled)
const autoSyncSqlOn = computed(() => !lockedByGit.value && store.autoSyncOutputsEnabled)

function onAutoSaveChange(enabled: boolean) {
  store.setAutoSave(enabled)
}

function onAutoSyncSqlChange(enabled: boolean) {
  store.setAutoSyncOutputs(enabled)
}
</script>

<template>
  <PopoverRoot>
    <PopoverTrigger
      class="status-pill"
      :class="`status-pill--${state}`"
      type="button"
      :title="`${label} · ${$t('toolbar.saveSettings')}`"
    >
      <span class="status-dot" aria-hidden="true"></span>
      <span class="status-text">{{ label }}</span>
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent class="tool-popover tool-popover--save" align="end" :side-offset="6">
        <div class="tool-popover-title">{{ $t('toolbar.saveSettings') }}</div>
        <div class="tool-popover-row">
          <span class="tool-popover-row-label" :title="$t('toolbar.autoSaveTitle')">{{ $t('toolbar.autoSave') }}</span>
          <AppSwitch
            :model-value="autoSaveOn"
            :disabled="lockedByGit"
            :aria-label="$t('toolbar.autoSave')"
            @update:model-value="onAutoSaveChange"
          />
        </div>
        <div class="tool-popover-row">
          <span class="tool-popover-row-label" :title="$t('toolbar.autoSyncSqlTitle')">{{ $t('toolbar.autoSyncSql') }}</span>
          <AppSwitch
            :model-value="autoSyncSqlOn"
            :disabled="lockedByGit"
            :aria-label="$t('toolbar.autoSyncSql')"
            @update:model-value="onAutoSyncSqlChange"
          />
        </div>
        <p class="tool-popover-hint">
          {{ lockedByGit ? $t('toolbar.autoSaveUnsupported') : $t('toolbar.saveSettingsHint') }}
        </p>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>

<style scoped>
.status-pill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 26px;
  padding: 0 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  background: var(--surface-2);
  color: var(--fg-muted);
  font-family: inherit;
  font-size: 12px;
  white-space: nowrap;
  cursor: pointer;
  flex: none;
  transition: background 0.12s ease, border-color 0.12s ease, color 0.12s ease;
}

.status-pill:hover,
.status-pill[data-state='open'] {
  border-color: var(--border-strong);
}

.status-pill:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}

.status-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--fg-subtle);
  flex: none;
}

.status-pill--saved {
  color: var(--success);
  background: var(--success-subtle);
  border-color: color-mix(in srgb, var(--success) 30%, transparent);
}

.status-pill--saved .status-dot {
  background: var(--success);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--success) 18%, transparent);
}

.status-pill--dirty {
  color: var(--warning);
  background: var(--warning-subtle);
  border-color: color-mix(in srgb, var(--warning) 32%, transparent);
}

.status-pill--dirty .status-dot {
  background: var(--warning);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--warning) 18%, transparent);
}

.status-pill--saving {
  color: var(--accent);
  background: var(--accent-subtle);
  border-color: var(--accent-border);
}

.status-pill--saving .status-dot {
  background: var(--accent);
  animation: status-pulse 1s ease-in-out infinite;
}

.status-pill--error {
  color: var(--danger);
  background: var(--danger-subtle);
  border-color: var(--danger-border);
}

.status-pill--error .status-dot {
  background: var(--danger);
}

@keyframes status-pulse {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0.35;
  }
}
</style>