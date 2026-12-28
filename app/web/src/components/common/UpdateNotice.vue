<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useDesktopUpdate } from '@/composables/useDesktopUpdate'

const { t } = useI18n()
const update = useDesktopUpdate()

const version = computed(() => update.snapshot.value?.version ?? '')
</script>

<template>
  <Transition name="update-notice">
    <div v-if="update.noticeVisible.value && version" class="update-notice" role="status">
      <svg class="update-notice-icon" viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
        <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" stroke-width="1.4" />
        <path
          d="M8 4.6v6.2M5.4 8.2 8 10.8l2.6-2.6"
          fill="none"
          stroke="currentColor"
          stroke-width="1.4"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
      <div class="update-notice-text">
        <div class="update-notice-title">{{ t('update.noticeTitle', { version }) }}</div>
        <div class="update-notice-body">{{ t('update.noticeBody') }}</div>
        <div class="update-notice-actions">
          <button type="button" class="btn btn-ghost btn-sm" @click="update.skipVersion()">
            {{ t('update.skipVersion') }}
          </button>
          <button type="button" class="btn btn-primary btn-sm" @click="update.startUpdate()">
            {{ t('update.update') }}
          </button>
        </div>
      </div>
      <button
        type="button"
        class="update-notice-close"
        :title="t('update.close')"
        :aria-label="t('update.close')"
        @click="update.dismissNotice()"
      >
        &times;
      </button>
    </div>
  </Transition>
</template>

<style scoped>
.update-notice {
  position: fixed;
  right: 18px;
  bottom: 18px;
  z-index: 950;
  display: flex;
  align-items: flex-start;
  gap: 9px;
  width: min(360px, calc(100vw - 32px));
  padding: 10px 10px 10px 12px;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-md);
  background: var(--surface);
  box-shadow: var(--shadow-lg);
  color: var(--fg);
}

.update-notice-icon {
  flex: 0 0 auto;
  margin-top: 1px;
  color: var(--accent);
}

.update-notice-text {
  flex: 1;
  min-width: 0;
}

.update-notice-title {
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.4;
}

.update-notice-body {
  margin-top: 3px;
  color: var(--fg-muted);
  font-size: 11.5px;
  line-height: 1.45;
}

.update-notice-actions {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
  margin-top: 9px;
}

.update-notice-close {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: none;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--fg-subtle);
  font-size: 15px;
  line-height: 1;
  cursor: pointer;
}

.update-notice-close:hover {
  background: var(--surface-3);
  color: var(--fg);
}

.update-notice-enter-active,
.update-notice-leave-active {
  transition:
    opacity 0.18s ease,
    transform 0.18s ease;
}

.update-notice-enter-from,
.update-notice-leave-to {
  opacity: 0;
  transform: translateY(6px);
}
</style>
