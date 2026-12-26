<script setup lang="ts">
import { computed } from 'vue'
import { useEditorStore } from '@/stores/editor'
import type { LogicalDeleteMode, LogicalDeleteMysqlStrategy } from 'schema-editor-core/types/schema'
import { resolveLogicalDeletePredicate } from 'schema-editor-core/utils/logical-delete'
import AppSelect from '@/components/ui/AppSelect.vue'

const store = useEditorStore()

const cfg = computed(() => store.getLogicalDelete())

const enabled = computed(() => cfg.value.enabled === true)

const mode = computed(() => cfg.value.mode ?? '')

/** timestamp / flag modes compute the predicate from the field; the predicate input is read-only in those modes */
const modeComputesPredicate = computed(() => mode.value === 'timestamp' || mode.value === 'flag')

const resolvedField = computed(() => (cfg.value.field ?? '').trim())

/** Effective not-deleted predicate with the current mode */
const resolvedPredicate = computed(() => (
  resolvedField.value ? resolveLogicalDeletePredicate(resolvedField.value, cfg.value) : ''
))

/** Legacy name-based inference shown as the placeholder when no predicate is written */
const derivedPredicate = computed(() => (
  resolvedField.value ? resolveLogicalDeletePredicate(resolvedField.value, { ...cfg.value, mode: undefined, predicate: '' }) : ''
))

function setMode(value: string) {
  store.setLogicalDelete({ mode: (value || undefined) as LogicalDeleteMode | undefined })
}
</script>

<template>
  <!-- Logical delete: declare the deletion marker field and decide how unique indexes bypass deleted rows -->
  <div class="section-card">
    <div class="section-header">{{ $t('logicalDelete.title') }}</div>
    <div class="section-body">
      <div class="form-row">
        <div class="form-group">
          <label class="ld-check" :title="$t('logicalDelete.enabledTip')">
            <input
              type="checkbox"
              class="checkbox"
              :checked="enabled"
              @change="store.setLogicalDelete({ enabled: ($event.target as HTMLInputElement).checked })"
            >
            <span>{{ $t('logicalDelete.enabled') }}</span>
          </label>
        </div>
      </div>

      <div class="form-row">
        <div class="form-group medium">
          <label class="form-label">{{ $t('logicalDelete.field') }}</label>
          <input
            class="form-input"
            :value="cfg.field ?? ''"
            :placeholder="$t('logicalDelete.fieldPlaceholder')"
            @input="store.setLogicalDelete({ field: ($event.target as HTMLInputElement).value })"
          >
        </div>
        <div class="form-group medium">
          <label class="form-label">{{ $t('logicalDelete.mode') }}</label>
          <AppSelect
            :model-value="mode"
            :title="$t('logicalDelete.modeTip')"
            :options="[
              { value: '', label: $t('logicalDelete.modeAuto') },
              { value: 'timestamp', label: $t('logicalDelete.modeTimestamp') },
              { value: 'flag', label: $t('logicalDelete.modeFlag') },
              { value: 'custom', label: $t('logicalDelete.modeCustom') },
            ]"
            @update:model-value="setMode"
          />
        </div>
      </div>

      <div class="form-row">
        <div class="form-group">
          <label class="form-label">{{ $t('logicalDelete.predicate') }}</label>
          <input
            class="form-input"
            :value="modeComputesPredicate ? resolvedPredicate : (cfg.predicate ?? '')"
            :disabled="modeComputesPredicate"
            :title="modeComputesPredicate ? $t('logicalDelete.modeComputesTip') : ''"
            :placeholder="derivedPredicate || $t('logicalDelete.predicatePlaceholder')"
            @input="store.setLogicalDelete({ predicate: ($event.target as HTMLInputElement).value })"
          >
          <div v-if="resolvedPredicate" class="ld-resolved">{{ $t('logicalDelete.resolvedPredicate', { predicate: resolvedPredicate }) }}</div>
        </div>
      </div>

      <div class="form-row">
        <div class="form-group">
          <label class="form-label">{{ $t('logicalDelete.mysqlStrategy') }}</label>
          <div class="radio-group">
            <label class="radio-option" v-for="opt in [
              { value: 'functional', label: $t('logicalDelete.functional') },
              { value: 'timestamp_union', label: $t('logicalDelete.timestampUnion') },
            ]" :key="opt.value">
              <input
                type="radio"
                class="radio"
                name="logicalDeleteMysqlStrategy"
                :value="opt.value"
                :checked="(cfg.mysql_strategy ?? 'functional') === opt.value"
                @change="store.setLogicalDelete({ mysql_strategy: opt.value as LogicalDeleteMysqlStrategy })"
              />
              <span class="radio-label">{{ opt.label }}</span>
            </label>
          </div>
        </div>
      </div>

      <div class="ld-hint">{{ $t('logicalDelete.applyHint') }}</div>
      <div class="ld-tip">{{ $t('logicalDelete.tip') }}</div>
    </div>
  </div>
</template>

<style scoped>
.ld-check {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  cursor: pointer;
  user-select: none;
}

/* Reuse the radio card styles from DdlOptionsPanel */
.radio-group {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.radio-option {
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  font-size: 12px;
  color: var(--fg);
  padding: 6px 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  transition: border-color .15s, background .15s;
}

.radio-option:hover {
  border-color: var(--accent);
  background: var(--accent-subtle-2);
}

.radio-label {
  font-size: 12px;
  color: var(--fg);
  font-family: 'Consolas', 'Monaco', monospace;
}

.ld-hint {
  margin-top: 10px;
  font-size: 11px;
  line-height: 1.6;
  color: var(--accent);
}

.ld-resolved {
  font-size: 11px;
  line-height: 1.5;
  color: var(--fg-subtle);
  font-family: 'Consolas', 'Monaco', monospace;
  word-break: break-all;
}

.ld-tip {
  margin-top: 10px;
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  color: var(--fg-subtle);
  font-size: 11px;
  line-height: 1.6;
}
</style>
