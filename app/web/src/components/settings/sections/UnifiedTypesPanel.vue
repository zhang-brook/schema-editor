<script setup lang="ts">
import { computed, ref } from 'vue'
import { useEditorStore } from '@/stores/editor'
import AppSelect from '@/components/ui/AppSelect.vue'
import type { UnifiedTypeDefinition } from 'schema-editor-core/types/schema'
import { displayFieldLength, displayFieldScale } from 'schema-editor-core/utils/file-helpers'

const store = useEditorStore()
const localUnifiedTypes = computed(() => store.commonConfig?.unified_types ?? [])

// ===== Unified Types sort (move up/down) =====
function moveUnifiedTypeUp(idx: number) {
  store.moveUnifiedType(idx, idx - 1)
}

function moveUnifiedTypeDown(idx: number) {
  store.moveUnifiedType(idx, idx + 1)
}

// ===== Drag-and-drop for Unified Types =====
const dragUnifiedTypeIdx = ref(-1)

function onUnifiedTypeDragStart(e: DragEvent, idx: number) {
  dragUnifiedTypeIdx.value = idx
  if (e.dataTransfer) {
    e.dataTransfer.effectAllowed = 'move'
  }
  const tr = (e.currentTarget as HTMLElement).closest('tr')
  tr?.classList.add('row-dragging')
}

function onUnifiedTypeDragOver(e: DragEvent) {
  e.preventDefault()
  if (e.dataTransfer) {
    e.dataTransfer.dropEffect = 'move'
  }
  ;(e.currentTarget as HTMLElement)?.classList.add('drag-over-row')
}

function onUnifiedTypeDragLeave(e: DragEvent) {
  ;(e.currentTarget as HTMLElement)?.classList.remove('drag-over-row')
}

function onUnifiedTypeDrop(e: DragEvent, toIdx: number) {
  e.preventDefault()
  ;(e.currentTarget as HTMLElement)?.classList.remove('drag-over-row')
  const fromIdx = dragUnifiedTypeIdx.value
  if (fromIdx < 0 || fromIdx === toIdx) return
  store.moveUnifiedType(fromIdx, toIdx > fromIdx ? toIdx - 1 : toIdx)
  dragUnifiedTypeIdx.value = -1
}

function onUnifiedTypeDragEnd(e: DragEvent) {
  const tr = (e.currentTarget as HTMLElement).closest('tr')
  tr?.classList.remove('row-dragging')
  document.querySelectorAll('.drag-over-row, .drag-over-tail').forEach(el => el.classList.remove('drag-over-row', 'drag-over-tail'))
  dragUnifiedTypeIdx.value = -1
}

function onUnifiedTypeDropTailOver(e: DragEvent) {
  e.preventDefault()
  if (e.dataTransfer) {
    e.dataTransfer.dropEffect = 'move'
  }
  ;(e.currentTarget as HTMLElement)?.classList.add('drag-over-tail')
}

function onUnifiedTypeDropTailLeave(e: DragEvent) {
  ;(e.currentTarget as HTMLElement)?.classList.remove('drag-over-tail')
}

function onUnifiedTypeDropTail(e: DragEvent) {
  e.preventDefault()
  ;(e.currentTarget as HTMLElement)?.classList.remove('drag-over-tail')
  const fromIdx = dragUnifiedTypeIdx.value
  store.moveUnifiedType(fromIdx, localUnifiedTypes.value.length - 1)
  dragUnifiedTypeIdx.value = -1
}

// Names are committed on change, never mutated before the atomic rename.
function finishRename(ut: UnifiedTypeDefinition, event: Event) {
  const input = event.target as HTMLInputElement
  const oldName = ut.name
  const requested = input.value.trim()
  input.value = store.renameUnifiedType(oldName, requested) ? requested : oldName
}

const newUnifiedTypeName = ref('')

function handleAddUnifiedType() {
  if (store.addUnifiedType(newUnifiedTypeName.value)) newUnifiedTypeName.value = ''
}

function handleDeleteUnifiedType(idx: number) {
  store.deleteUnifiedType(idx)
}

/** Read a SQLite mapping value (returns an empty string when unset) */
function sqliteValue(ut: UnifiedTypeDefinition, key: 'type' | 'length' | 'scale'): string {
  const value = ut.sqlite?.[key]
  return value === undefined || value === null ? '' : String(value)
}
</script>

<template>
    <!-- Unified Types -->
    <div class="section-card">
      <div class="section-header">
        <span>
          {{ $t('commonConfig.unifiedTypesTitle') }}
          <span class="badge">{{ $t('commonConfig.badge', { n: localUnifiedTypes.length }) }}</span>
        </span>
        <div class="header-actions">
          <input
            v-model="newUnifiedTypeName"
            class="form-input new-field-input"
            :placeholder="$t('commonConfig.newTypePlaceholder')"
            @keyup.enter="handleAddUnifiedType"
          />
          <button class="btn btn-sm btn-primary" @click="handleAddUnifiedType">{{ $t('commonConfig.addType') }}</button>
        </div>
      </div>
      <div class="section-body" style="padding: 0; overflow-x: auto;">
        <table class="common-fields-table">
          <thead>
            <tr>
              <th style="width:24px;"></th>
              <th>{{ $t('commonConfig.unifiedTypes.name') }}</th>
              <th>{{ $t('commonConfig.unifiedTypes.description') }}</th>
              <th>{{ $t('commonConfig.unifiedTypes.mysqlType') }}</th>
              <th>{{ $t('commonConfig.unifiedTypes.mysqlLength') }}</th>
              <th>{{ $t('commonConfig.unifiedTypes.mysqlScale') }}</th>
              <th>{{ $t('commonConfig.unifiedTypes.postgresqlType') }}</th>
              <th>{{ $t('commonConfig.unifiedTypes.postgresqlLength') }}</th>
              <th>{{ $t('commonConfig.unifiedTypes.postgresqlScale') }}</th>
              <th>{{ $t('commonConfig.unifiedTypes.sqliteType') }}</th>
              <th>{{ $t('commonConfig.unifiedTypes.sqliteLength') }}</th>
              <th>{{ $t('commonConfig.unifiedTypes.sqliteScale') }}</th>
              <th style="width:60px;">{{ $t('commonConfig.unifiedTypes.quoteDefault') }}</th>
              <th style="width:136px;">{{ $t('commonConfig.unifiedTypes.defaultInput') }}</th>
              <th class="col-actions" style="width:84px;"></th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="(ut, idx) in localUnifiedTypes"
              :key="ut.name"
              @dragover="onUnifiedTypeDragOver"
              @dragleave="onUnifiedTypeDragLeave"
              @drop="onUnifiedTypeDrop($event, idx)"
            >
              <!-- drag handle -->
              <td
                class="drag-handle-cell"
                draggable="true"
                @dragstart="onUnifiedTypeDragStart($event, idx)"
                @dragend="onUnifiedTypeDragEnd"
                :title="$t('commonConfig.dragToSort')"
              >
                <span class="drag-handle">⋮⋮</span>
              </td>
              <td>
                <input
                  class="table-input"
                  :value="ut.name"
                  @change="finishRename(ut, $event)"
                  style="min-width:80px;"
                />
              </td>
              <td>
                <input
                  class="table-input"
                  :value="ut.description"
                  @input="store.updateUnifiedType(ut.name, { description: ($event.target as HTMLInputElement).value }, true)"
                  style="min-width:100px;"
                />
              </td>
              <td>
                <input
                  class="table-input"
                  :value="ut.mysql.type"
                  @input="store.setUnifiedTypeMappingValue(ut.name, 'mysql', 'type', ($event.target as HTMLInputElement).value)"
                  style="min-width:80px;"
                />
              </td>
              <td>
                <input
                  class="table-input"
                  :value="displayFieldLength(ut.mysql.length)"
                  @input="store.setUnifiedTypeMappingValue(ut.name, 'mysql', 'length', ($event.target as HTMLInputElement).value)"
                  style="width:60px;"
                />
              </td>
              <td>
                <input
                  class="table-input"
                  :value="displayFieldScale(ut.mysql.scale)"
                  @input="store.setUnifiedTypeMappingValue(ut.name, 'mysql', 'scale', ($event.target as HTMLInputElement).value)"
                  style="width:50px;"
                />
              </td>
              <td>
                <input
                  class="table-input"
                  :value="ut.postgresql.type"
                  @input="store.setUnifiedTypeMappingValue(ut.name, 'postgresql', 'type', ($event.target as HTMLInputElement).value)"
                  style="min-width:80px;"
                />
              </td>
              <td>
                <input
                  class="table-input"
                  :value="displayFieldLength(ut.postgresql.length)"
                  @input="store.setUnifiedTypeMappingValue(ut.name, 'postgresql', 'length', ($event.target as HTMLInputElement).value)"
                  style="width:60px;"
                />
              </td>
              <td>
                <input
                  class="table-input"
                  :value="displayFieldScale(ut.postgresql.scale)"
                  @input="store.setUnifiedTypeMappingValue(ut.name, 'postgresql', 'scale', ($event.target as HTMLInputElement).value)"
                  style="width:50px;"
                />
              </td>
              <td>
                <input
                  class="table-input"
                  :value="sqliteValue(ut, 'type')"
                  @input="store.setUnifiedTypeMappingValue(ut.name, 'sqlite', 'type', ($event.target as HTMLInputElement).value)"
                  style="min-width:80px;"
                />
              </td>
              <td>
                <input
                  class="table-input"
                  :value="sqliteValue(ut, 'length')"
                  @input="store.setUnifiedTypeMappingValue(ut.name, 'sqlite', 'length', ($event.target as HTMLInputElement).value)"
                  style="width:60px;"
                />
              </td>
              <td>
                <input
                  class="table-input"
                  :value="sqliteValue(ut, 'scale')"
                  @input="store.setUnifiedTypeMappingValue(ut.name, 'sqlite', 'scale', ($event.target as HTMLInputElement).value)"
                  style="width:50px;"
                />
              </td>
              <td style="text-align:center;">
                <input type="checkbox" class="checkbox checkbox-sm" :checked="!!ut.quote_default" @change="store.updateUnifiedType(ut.name, { quote_default: ($event.target as HTMLInputElement).checked })" />
              </td>
              <td style="text-align:center;">
                <AppSelect
                  variant="table"
                  :model-value="ut.default_input ?? ''"
                  :options="[
                    { value: '', label: $t('commonConfig.unifiedTypes.defaultInputText') },
                    { value: 'boolean', label: $t('commonConfig.unifiedTypes.defaultInputBoolean') },
                  ]"
                  @update:model-value="store.updateUnifiedType(ut.name, { default_input: $event === 'boolean' ? 'boolean' : undefined })"
                />
              </td>
              <td class="col-actions">
                <div class="row-actions">
                  <button type="button" class="btn-icon" @click="moveUnifiedTypeUp(idx)" :disabled="idx === 0" :title="$t('commonConfig.moveUp')" :aria-label="$t('commonConfig.moveUp')">↑</button>
                  <button type="button" class="btn-icon" @click="moveUnifiedTypeDown(idx)" :disabled="idx === localUnifiedTypes.length - 1" :title="$t('commonConfig.moveDown')" :aria-label="$t('commonConfig.moveDown')">↓</button>
                  <button
                    type="button"
                    class="btn-icon btn-icon--danger"
                    @click="handleDeleteUnifiedType(idx)"
                    :title="$t('commonConfig.deleteType')"
                    :aria-label="$t('commonConfig.deleteType')"
                  >&times;</button>
                </div>
              </td>
            </tr>
            <!-- Tail drop zone -->
            <tr
              v-if="localUnifiedTypes.length > 0"
              class="drop-tail-row"
              @dragover="onUnifiedTypeDropTailOver"
              @dragleave="onUnifiedTypeDropTailLeave"
              @drop="onUnifiedTypeDropTail"
            >
              <td :colspan="15"></td>
            </tr>
            <tr v-if="localUnifiedTypes.length === 0">
              <td colspan="15" style="text-align:center; color:var(--fg-subtle); padding:16px;">
                {{ $t('commonConfig.emptyTypes') }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
</template>

<style scoped>
.new-field-input {
  width: 160px;
  height: 28px;
  font-size: 12px;
}

.common-fields-table tbody tr:hover {
  background: var(--surface-2);
}

/* Row actions: quiet icon buttons, delete turns red on hover */
.col-actions {
  text-align: center;
}

.row-actions {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 1px;
}

.row-actions .btn-icon {
  font-size: 13px;
  line-height: 1;
}

.btn-icon--danger:hover:not(:disabled) {
  background: var(--danger-subtle);
  color: var(--danger);
}

/* Drag-and-drop styles */
.drag-handle-cell {
  cursor: grab;
  text-align: center;
  padding: 4px 4px !important;
  user-select: none;
}

.drag-handle {
  color: var(--border-strong);
  font-size: 13px;
  letter-spacing: -2px;
  line-height: 1;
  transition: color .15s;
}

.drag-handle-cell:hover .drag-handle {
  color: var(--fg-subtle);
}

.row-dragging {
  opacity: 0.4;
}

.drag-over-row {
  border-top: 2px solid var(--accent) !important;
}

.drop-tail-row {
  height: 8px;
}

.drop-tail-row td {
  padding: 0 !important;
  border-bottom: none;
}

.drop-tail-row.drag-over-tail {
  border-top: 2px solid var(--accent);
}
</style>
