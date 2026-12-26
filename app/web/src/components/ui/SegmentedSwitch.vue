<script setup lang="ts">
/** Segmented switch option */
export interface SegmentedOption {
  value: string
  label: string
  /** Hover tooltip (optional) */
  title?: string
}

const props = defineProps<{
  modelValue: string
  options: SegmentedOption[]
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

function select(opt: SegmentedOption) {
  if (opt.value !== props.modelValue) emit('update:modelValue', opt.value)
}
</script>

<template>
  <!-- Segmented switch: a recessed track with the active option raised as a chip -->
  <div class="segmented" role="group">
    <button
      v-for="opt in options"
      :key="opt.value"
      class="segmented-btn"
      :class="{ active: modelValue === opt.value }"
      :title="opt.title"
      type="button"
      :aria-pressed="modelValue === opt.value"
      @click="select(opt)"
    >{{ opt.label }}</button>
  </div>
</template>

<style scoped>
.segmented {
  display: inline-flex;
  flex-shrink: 0;
  gap: 1px;
  padding: 2px;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: var(--radius);
}

.segmented-btn {
  height: 22px;
  padding: 0 9px;
  border: 0;
  border-radius: calc(var(--radius) - 2px);
  background: transparent;
  color: var(--fg-muted);
  font-family: inherit;
  font-size: 11.5px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease;
}

.segmented-btn:not(.active):hover {
  color: var(--fg);
}

.segmented-btn:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}

.segmented-btn.active {
  background: var(--surface);
  color: var(--fg);
  font-weight: 600;
  box-shadow: var(--shadow-sm);
}
</style>