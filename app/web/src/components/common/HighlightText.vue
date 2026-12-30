<script setup lang="ts">
import { computed } from 'vue'
import { highlightSegments } from '@/utils/search-highlight'

const props = defineProps<{
  text: string
  query: string
}>()

const segments = computed(() => highlightSegments(props.text, props.query))
</script>

<template>
  <span class="hl-text"><template v-for="(segment, index) in segments" :key="index"><mark v-if="segment.match" class="hl-mark">{{ segment.text }}</mark><template v-else>{{ segment.text }}</template></template></span>
</template>

<style scoped>
.hl-text {
  white-space: inherit;
}

.hl-mark {
  padding: 0 1px;
  border-radius: 2px;
  background: color-mix(in srgb, var(--accent) 24%, transparent);
  color: inherit;
  font-weight: inherit;
}
</style>