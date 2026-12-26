<script setup lang="ts">
import { SwitchRoot, SwitchThumb } from 'reka-ui'

/** Accessible on/off switch used in popovers and setting rows */
defineProps<{
  modelValue: boolean
  disabled?: boolean
  ariaLabel?: string
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
}>()
</script>

<template>
  <SwitchRoot
    class="app-switch"
    :model-value="modelValue"
    :disabled="disabled"
    :aria-label="ariaLabel"
    @update:model-value="emit('update:modelValue', $event === true)"
  >
    <SwitchThumb class="app-switch-thumb" />
  </SwitchRoot>
</template>

<style scoped>
.app-switch {
  position: relative;
  display: inline-flex;
  align-items: center;
  flex: none;
  width: 30px;
  height: 17px;
  padding: 0;
  border: none;
  border-radius: var(--radius-pill);
  background: var(--border-strong);
  cursor: pointer;
  transition: background 0.15s ease, box-shadow 0.15s ease;
}

.app-switch:hover:not(:disabled) {
  background: var(--fg-subtle);
}

.app-switch[data-state='checked'] {
  background: var(--accent);
}

.app-switch[data-state='checked']:hover:not(:disabled) {
  background: var(--accent-hover);
}

.app-switch:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}

.app-switch:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.app-switch-thumb {
  display: block;
  width: 13px;
  height: 13px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.25);
  transform: translateX(2px);
  transition: transform 0.15s ease;
  pointer-events: none;
}

.app-switch[data-state='checked'] .app-switch-thumb {
  transform: translateX(15px);
}
</style>