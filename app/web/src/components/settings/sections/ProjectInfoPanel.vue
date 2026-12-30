<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useEditorStore } from '@/stores/editor'
import type { ValidationIssue } from 'schema-editor-core/core/validation'
import { resolveValidationTarget, type ValidationTarget } from '@/utils/validation-target'

const store = useEditorStore()
const { t } = useI18n()

/** Maximum number of validation issues rendered in the panel; the rest is summarized by count */
const MAX_VISIBLE_ISSUES = 100
const visibleIssues = computed(() =>
  store.validationIssues.slice(0, MAX_VISIBLE_ISSUES).map(issue => ({
    issue,
    target: resolveValidationTarget(issue, store.schemas),
  })),
)
const hiddenIssueCount = computed(() => Math.max(0, store.validationIssues.length - MAX_VISIBLE_ISSUES))

/** Display name of a jump target: tables show schema.table, unnamed documents fall back to a placeholder */
function targetName(target: ValidationTarget): string {
  const fallback = '(unnamed)'
  if (target.kind === 'table') return `${target.schemaName || fallback}.${target.tableName || fallback}`
  if (target.kind === 'schema') return target.schemaName || fallback
  return ''
}

/** Render the issue text in the current UI language; falls back to the English message when no key is attached */
function issueMessage(issue: ValidationIssue): string {
  if (!issue.messageKey) return issue.message
  return t(issue.messageKey, issue.messageParams ?? {})
}

function jumpText(target: ValidationTarget): string {
  if (target.kind === 'table') return t('commonConfig.validationJumpTable', { name: targetName(target) })
  if (target.kind === 'schema') return t('commonConfig.validationJumpSchema', { name: targetName(target) })
  return t('commonConfig.validationJumpCommon')
}

/** Jump to the editor location behind the issue: table / schema in structure design, or General Config for common.json */
function jumpToTarget(target: ValidationTarget) {
  if (target.kind === 'table') {
    if (target.initialData) store.requestTableEditorTab('initial-data')
    store.selectTable(target.schemaIdx, target.tableIdx)
    store.selectSettingsTab('structure')
  } else if (target.kind === 'schema') {
    store.selectSchemaOnly(target.schemaIdx)
    store.selectSettingsTab('structure')
  } else {
    store.openProjectConfigSubTab('general')
  }
}
</script>

<template>
  <!-- Project info: saved with the project into common.json -->
  <div class="section-card">
    <div class="section-body">
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">{{ $t('commonConfig.projectName') }}</label>
          <input
            class="form-input"
            type="text"
            :value="store.projectName"
            :placeholder="$t('commonConfig.projectNamePlaceholder')"
            @input="store.setProjectName(($event.target as HTMLInputElement).value)"
          />
          <p class="form-hint">{{ $t('commonConfig.projectNameHint') }}</p>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">{{ $t('commonConfig.projectDescription') }}</label>
          <textarea
            class="form-input"
            rows="3"
            :value="store.projectDescription"
            :placeholder="$t('commonConfig.projectDescriptionPlaceholder')"
            @input="store.setProjectDescription(($event.target as HTMLTextAreaElement).value)"
          ></textarea>
        </div>
      </div>
    </div>
  </div>

  <!-- Structure validation: checks the live project against the generated JSON Schemas and the semantic rules -->
  <div class="section-card">
    <div class="section-body">
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">{{ $t('commonConfig.validationTitle') }}</label>
          <p v-if="store.validationIssues.length === 0" class="validation-ok">{{ $t('commonConfig.validationOk') }}</p>
          <template v-else>
            <p class="validation-summary">
              <span v-if="store.validationErrorCount > 0" class="validation-count is-error">
                {{ $t('commonConfig.validationErrorCount', { count: store.validationErrorCount }) }}
              </span>
              <span v-if="store.validationWarningCount > 0" class="validation-count is-warning">
                {{ $t('commonConfig.validationWarningCount', { count: store.validationWarningCount }) }}
              </span>
            </p>
            <ul class="validation-list">
              <li
                v-for="({ issue, target }, index) in visibleIssues"
                :key="`${issue.file}:${issue.pointer}:${issue.code}:${index}`"
                class="validation-item"
                :class="`is-${issue.severity}`"
              >
                <div class="validation-item-head">
                  <span class="validation-code">{{ issue.code }}</span>
                  <span class="validation-location">{{ issue.file }}{{ issue.pointer ? `#${issue.pointer}` : '' }}</span>
                  <button
                    v-if="target"
                    type="button"
                    class="validation-jump"
                    :title="jumpText(target)"
                    @click="jumpToTarget(target)"
                  >
                    <span class="validation-jump-label">{{ jumpText(target) }}</span>
                    <span class="validation-jump-arrow" aria-hidden="true">↗</span>
                  </button>
                </div>
                <div class="validation-message">{{ issueMessage(issue) }}</div>
              </li>
            </ul>
            <p v-if="hiddenIssueCount > 0" class="form-hint">
              {{ $t('commonConfig.validationMore', { count: hiddenIssueCount }) }}
            </p>
          </template>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
textarea.form-input {
  resize: vertical;
  min-height: 64px;
  line-height: 1.5;
}

.form-hint {
  margin: 0;
  font-size: 11px;
  color: var(--fg-subtle);
}

.validation-ok {
  margin: 0;
  font-size: 12px;
  color: var(--success);
}

.validation-summary {
  display: flex;
  gap: 8px;
  margin: 0 0 8px;
  font-size: 12px;
}

.validation-count {
  padding: 1px 6px;
  border-radius: 4px;
  font-weight: 500;
}

.validation-count.is-error {
  color: var(--danger);
  background: var(--danger-subtle);
  border: 1px solid var(--danger-border);
}

.validation-count.is-warning {
  color: var(--warning);
  background: var(--warning-subtle);
  border: 1px solid var(--warning-border);
}

.validation-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 280px;
  margin: 0;
  padding: 0 4px 0 0;
  overflow-y: auto;
  list-style: none;
}

.validation-item {
  padding: 6px 8px;
  border-left: 3px solid var(--fg-subtle);
  border-radius: 4px;
  background: var(--bg-subtle, rgba(127, 127, 127, 0.08));
  font-size: 12px;
  line-height: 1.5;
}

.validation-item.is-error {
  border-left-color: var(--danger);
}

.validation-item.is-warning {
  border-left-color: var(--warning);
}

.validation-item-head {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: baseline;
}

.validation-code {
  font-weight: 600;
}

.validation-item.is-error .validation-code {
  color: var(--danger);
}

.validation-item.is-warning .validation-code {
  color: var(--warning);
}

.validation-location {
  color: var(--fg-subtle);
  word-break: break-all;
}

/* Jump link on the right of the issue head: opens the table / schema / config the issue lives in */
.validation-jump {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex: 0 1 auto;
  max-width: 100%;
  min-width: 0;
  margin-left: auto;
  padding: 0;
  border: none;
  border-radius: 3px;
  background: transparent;
  color: var(--accent);
  font: inherit;
  font-weight: 500;
  cursor: pointer;
}

.validation-jump:hover .validation-jump-label {
  text-decoration: underline;
}

.validation-jump:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}

.validation-jump-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.validation-jump-arrow {
  flex: none;
  font-size: 11px;
  line-height: 1;
}

.validation-message {
  margin-top: 2px;
  color: var(--fg);
  word-break: break-word;
}
</style>