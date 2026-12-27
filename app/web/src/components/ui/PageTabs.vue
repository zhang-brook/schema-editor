<script setup lang="ts" generic="T extends string">
/** Page-level tabs: the underline marks the current page, used for in-page switching between sibling views */
defineProps<{
  modelValue: T
  options: { value: T; label: string }[]
}>()

const emit = defineEmits<{
  'update:modelValue': [value: T]
}>()
</script>

<template>
  <div class="page-tabs" role="tablist">
    <button
      v-for="opt in options"
      :key="opt.value"
      class="page-tab"
      :class="{ active: modelValue === opt.value }"
      type="button"
      role="tab"
      :aria-selected="modelValue === opt.value"
      @click="emit('update:modelValue', opt.value)"
    >{{ opt.label }}</button>
  </div>
</template>

<style scoped>
.page-tabs {
  display: flex;
  gap: 2px;
  border-bottom: 1px solid var(--border);
  margin-bottom: 16px;
}

.page-tab {
  padding: 8px 14px 9px;
  border: none;
  border-bottom: 2px solid transparent;
  margin-bottom: -1px;
  background: none;
  font-family: inherit;
  font-size: 13px;
  font-weight: 500;
  color: var(--fg-muted);
  cursor: pointer;
  user-select: none;
  transition: color 0.15s ease, border-color 0.15s ease;
}

.page-tab:not(.active):hover {
  color: var(--fg);
}

.page-tab:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}

.page-tab.active {
  color: var(--accent);
  border-bottom-color: var(--accent);
  font-weight: 600;
}
</style>