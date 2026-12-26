<script setup lang="ts">
/** Shared button primitive: wraps the `.btn` classes from assets/style/btn.css */
withDefaults(defineProps<{
  variant?: 'default' | 'primary' | 'danger' | 'ghost'
  size?: 'md' | 'sm'
  block?: boolean
  type?: 'button' | 'submit' | 'reset'
}>(), {
  variant: 'default',
  size: 'md',
  type: 'button',
})
</script>

<template>
  <button
    :type="type"
    class="btn"
    :class="[
      variant !== 'default' ? `btn-${variant}` : '',
      size === 'sm' ? 'btn-sm' : '',
      block ? 'btn-block' : '',
    ]"
  >
    <slot />
  </button>
</template>