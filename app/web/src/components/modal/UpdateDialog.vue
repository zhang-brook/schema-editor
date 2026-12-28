<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { UpdateChannel } from 'schema-editor-bridge'
import { APP_VERSION } from '@/utils/build-info'
import { channelState, formatBytes, parseReleaseNotes } from '@/utils/update'
import { useDesktopUpdate } from '@/composables/useDesktopUpdate'
import { useEscClose } from '@/composables/useEscClose'
import { useEditorStore } from '@/stores/editor'

const { t } = useI18n()
const update = useDesktopUpdate()

const isPrereleaseBuild = APP_VERSION.includes('-')
const checkPrerelease = ref(false)
const selectedChannel = ref<UpdateChannel>(isPrereleaseBuild ? 'alpha' : 'stable')

// The opt-in is per dialog session; it turns back off when the dialog reopens.
watch(
  () => update.dialogOpen.value,
  (open) => {
    if (!open) return
    checkPrerelease.value = isPrereleaseBuild
    selectedChannel.value = isPrereleaseBuild ? 'alpha' : 'stable'
  },
  { immediate: true },
)

useEscClose(
  computed(() => update.dialogOpen.value),
  () => close(),
)

// The alpha card only exists while the opt-in is on
const alphaEnabled = computed(() => isPrereleaseBuild || checkPrerelease.value)

const status = computed(() => update.snapshot.value?.status ?? 'idle')
const channelBusy = computed(
  () =>
    status.value === 'checking' || status.value === 'downloading' || status.value === 'cancelling',
)
const canChoosePrerelease = computed(() =>
  ['idle', 'checking', 'not-available', 'error'].includes(status.value),
)
const canRecheck = computed(() => status.value === 'not-available' || status.value === 'idle')
const currentVersion = computed(() => update.snapshot.value?.currentVersion ?? APP_VERSION)
const latestVersion = computed(() => update.snapshot.value?.version ?? null)
const latestStableVersion = computed(() => update.snapshot.value?.stableVersion ?? null)
const latestPrereleaseVersion = computed(() => update.snapshot.value?.prereleaseVersion ?? null)

const stableLoading = computed(
  () => status.value === 'checking' && latestStableVersion.value === null,
)
const alphaLoading = computed(
  () => status.value === 'checking' && latestPrereleaseVersion.value === null,
)

const stableState = computed(() => channelState(latestStableVersion.value, currentVersion.value))
const alphaState = computed(() => channelState(latestPrereleaseVersion.value, currentVersion.value))

const selectedVersion = computed(() =>
  selectedChannel.value === 'stable' ? latestStableVersion.value : latestPrereleaseVersion.value,
)
const selectedState = computed(() =>
  selectedChannel.value === 'stable' ? stableState.value : alphaState.value,
)
// Release notes belong to the release the last check resolved, which is not
// necessarily the card the user picked.
const showsSelectedNotes = computed(
  () => latestVersion.value !== null && latestVersion.value === selectedVersion.value,
)
const canStartSelected = computed(() => selectedState.value === 'update' && !channelBusy.value)
const primaryLabel = computed(() => {
  if (status.value === 'checking') return t('update.checking')
  if (selectedState.value === 'update' && selectedVersion.value) {
    return t('update.updateTo', { version: selectedVersion.value })
  }
  if (selectedState.value === 'newer') return t('update.channelInstalledNewer')
  if (selectedState.value === 'current') return t('update.channelUpToDate')
  return t('update.update')
})

function stateLabel(state: ReturnType<typeof channelState>): string {
  if (state === 'update') return t('update.channelUpdateAvailable')
  if (state === 'current') return t('update.channelUpToDate')
  if (state === 'newer') return t('update.channelInstalledNewer')
  return ''
}

const percent = computed(() => Math.round((update.snapshot.value?.progress ?? 0) * 100))
const transfer = computed(() => {
  const current = update.snapshot.value
  if (!current || current.transferred == null || current.total == null) return ''
  const speed = current.bytesPerSecond == null ? '' : ` · ${formatBytes(current.bytesPerSecond)}/s`
  return `${formatBytes(current.transferred)} / ${formatBytes(current.total)}${speed}`
})

const sourceLabel = computed(() => {
  const current = update.snapshot.value
  if (!current?.metadataSource) return ''
  if (current.metadataSource === 'github') return 'GitHub'
  return current.metadataUrl ?? 'Schema Editor'
})
const downloadLabel = computed(() => update.snapshot.value?.downloadUrl ?? '')
const noteLines = computed(() => parseReleaseNotes(update.snapshot.value?.releaseNotes))

const message = computed(() => {
  switch (status.value) {
    case 'checking':
      return t('update.checking')
    case 'not-available':
    case 'available':
      if (selectedState.value === 'update') return t('update.available')
      if (selectedState.value === 'newer') return t('update.channelInstalledNewer')
      return t('update.upToDate')
    case 'downloading':
      return t('update.downloading')
    case 'cancelling':
      return t('update.cancelling')
    case 'downloaded':
      return update.installBlocked.value ? t('update.installBlocked') : t('update.downloaded')
    case 'error':
      return update.lastOperation.value === 'download'
        ? t('update.downloadFailed')
        : t('update.checkFailed')
    case 'unsupported':
      return update.snapshot.value?.reason === 'development'
        ? t('update.development')
        : t('update.unsupported')
    default:
      return ''
  }
})

function close(): void {
  update.closeDialog()
}

function recheck(): void {
  void update.check(checkPrerelease.value, selectedChannel.value)
}

function selectChannel(channel: UpdateChannel): void {
  if (channelBusy.value) return
  selectedChannel.value = channel
}

// The alpha card follows the opt-in, so turning it on has to fetch that
// channel's version right away instead of waiting for the next check.
function onPrereleaseChange(): void {
  if (!alphaEnabled.value) selectedChannel.value = 'stable'
  void update.check(checkPrerelease.value, selectedChannel.value)
}

function startSelectedUpdate(): void {
  if (!canStartSelected.value) return
  void update.download(selectedChannel.value)
}

async function copyDownloadUrl(): Promise<void> {
  if (!downloadLabel.value) return
  const store = useEditorStore()
  try {
    await navigator.clipboard.writeText(downloadLabel.value)
    store.showToast(t('update.linkCopied'))
  } catch {
    store.showToast(t('update.copyFailed'))
  }
}
</script>

<template>
  <div v-if="update.dialogOpen.value" class="modal-overlay" @click.self="close">
    <div class="modal-box update-dialog" role="dialog" aria-modal="true">
      <div class="modal-header">
        <h3>{{ t('update.title') }}</h3>
        <button
          class="modal-close-btn"
          type="button"
          :aria-label="t('update.close')"
          @click="close"
        >
          &times;
        </button>
      </div>

      <div class="update-body">
        <div class="update-versions">
          <div class="update-card">
            <span class="update-card-label">{{ t('update.currentVersion') }}</span>
            <strong class="update-card-value">{{ currentVersion }}</strong>
          </div>
          <template v-if="status !== 'unsupported'">
            <button
              type="button"
              class="update-card update-card-selectable"
              :class="{ 'is-selected': selectedChannel === 'stable' }"
              :aria-pressed="selectedChannel === 'stable'"
              :disabled="channelBusy"
              @click="selectChannel('stable')"
            >
              <span class="update-card-label">{{ t('update.latestStableVersion') }}</span>
              <span class="update-card-value-row">
                <span v-if="stableLoading" class="update-spinner" />
                <strong v-else class="update-card-value">{{ latestStableVersion ?? '—' }}</strong>
                <span v-if="!stableLoading && stateLabel(stableState)" class="update-card-state">
                  ({{ stateLabel(stableState) }})
                </span>
              </span>
            </button>
            <button
              v-if="alphaEnabled"
              type="button"
              class="update-card update-card-selectable"
              :class="{ 'is-selected': selectedChannel === 'alpha' }"
              :aria-pressed="selectedChannel === 'alpha'"
              :disabled="channelBusy"
              @click="selectChannel('alpha')"
            >
              <span class="update-card-label">{{ t('update.latestAlphaVersion') }}</span>
              <span class="update-card-value-row">
                <span v-if="alphaLoading" class="update-spinner" />
                <strong v-else class="update-card-value">{{
                  latestPrereleaseVersion ?? '—'
                }}</strong>
                <span v-if="!alphaLoading && stateLabel(alphaState)" class="update-card-state">
                  ({{ stateLabel(alphaState) }})
                </span>
              </span>
            </button>
          </template>
        </div>

        <div
          class="update-status"
          :class="{
            'is-error': status === 'error',
            'is-busy': channelBusy || update.installing.value,
          }"
          aria-live="polite"
        >
          <span v-if="channelBusy || update.installing.value" class="update-spinner" />
          <p>{{ message }}</p>
        </div>

        <p v-if="status === 'error' && update.snapshot.value?.error" class="update-error-detail">
          {{ update.snapshot.value.error }}
        </p>

        <div v-if="sourceLabel" class="update-source">
          <p class="update-source-row">
            <span>{{ t('update.metadataSource', { source: sourceLabel }) }}</span>
          </p>
          <p v-if="downloadLabel" class="update-source-row">
            <span class="update-source-label">{{ t('update.downloadAddress') }}</span>
            <button
              type="button"
              class="update-source-link"
              :title="t('update.clickToCopy')"
              @click="copyDownloadUrl"
            >
              {{ downloadLabel }}
            </button>
          </p>
        </div>

        <div v-if="status === 'downloading' || status === 'cancelling'" class="update-progress">
          <div class="update-progress-bar">
            <span :style="{ width: `${percent}%` }" />
          </div>
          <div class="update-progress-meta">
            <span>{{ percent }}%</span>
            <span v-if="transfer">{{ transfer }}</span>
          </div>
        </div>

        <section v-if="showsSelectedNotes && noteLines.length" class="update-notes">
          <h4>{{ t('update.releaseNotes') }}</h4>
          <div class="update-notes-body">
            <template v-for="(line, index) in noteLines" :key="index">
              <p v-if="line.kind === 'heading'" class="update-notes-heading">{{ line.text }}</p>
              <p v-else-if="line.kind === 'item'" class="update-notes-item">{{ line.text }}</p>
              <p v-else class="update-notes-text">{{ line.text }}</p>
            </template>
          </div>
        </section>
        <p v-else-if="showsSelectedNotes && status === 'available'" class="update-muted">
          {{ t('update.noReleaseNotes') }}
        </p>
      </div>

      <div class="modal-actions update-footer">
        <label v-if="canChoosePrerelease" class="update-prerelease">
          <input
            v-model="checkPrerelease"
            type="checkbox"
            :disabled="isPrereleaseBuild || status === 'checking'"
            @change="onPrereleaseChange"
          />
          <span>{{ t('update.checkPrerelease') }}</span>
          <span class="update-prerelease-hint">{{ t('update.checkPrereleaseOnce') }}</span>
        </label>

        <template v-if="status === 'downloading' || status === 'cancelling'">
          <button type="button" class="btn btn-sm" @click="close">{{ t('update.close') }}</button>
          <button
            type="button"
            class="btn btn-primary btn-sm"
            :disabled="status === 'cancelling'"
            @click="update.cancel()"
          >
            {{ status === 'cancelling' ? t('update.cancelling') : t('update.cancelDownload') }}
          </button>
        </template>
        <template v-else-if="status === 'downloaded'">
          <button
            v-if="!update.installing.value"
            type="button"
            class="btn btn-primary btn-sm"
            @click="update.install()"
          >
            {{ t('update.restartInstall') }}
          </button>
        </template>
        <template v-else-if="status === 'error'">
          <button type="button" class="btn btn-sm" @click="close">{{ t('update.close') }}</button>
          <button type="button" class="btn btn-primary btn-sm" @click="recheck">
            {{ t('update.retry') }}
          </button>
        </template>
        <template v-else-if="status === 'unsupported'">
          <button type="button" class="btn btn-sm" @click="close">{{ t('update.close') }}</button>
          <button type="button" class="btn btn-primary btn-sm" @click="update.openReleases()">
            {{ t('update.openReleases') }}
          </button>
        </template>
        <template v-else>
          <button type="button" class="btn btn-sm" @click="close">
            {{ selectedState === null ? t('update.close') : t('update.later') }}
          </button>
          <button
            v-if="selectedState === 'update'"
            type="button"
            class="btn btn-sm"
            @click="update.openReleases(selectedVersion ?? undefined)"
          >
            {{ t('update.manualDownload') }}
          </button>
          <button
            v-if="selectedState !== null"
            type="button"
            class="btn btn-primary btn-sm"
            :disabled="!canStartSelected"
            @click="startSelectedUpdate"
          >
            {{ primaryLabel }}
          </button>
          <button
            v-else-if="canRecheck"
            type="button"
            class="btn btn-primary btn-sm"
            @click="recheck"
          >
            {{ t('update.checkAgain') }}
          </button>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
.update-dialog {
  max-width: 560px;
  max-height: min(680px, 86vh);
}

.update-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.update-versions {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
  gap: 10px;
}

.update-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--surface);
  color: var(--fg);
  text-align: left;
}

.update-card-selectable {
  width: 100%;
  font: inherit;
  cursor: pointer;
  transition:
    border-color 0.15s ease,
    background 0.15s ease;
}

.update-card-selectable:hover:not(:disabled) {
  background: var(--surface-3);
}

.update-card-selectable:disabled {
  cursor: default;
  opacity: 0.65;
}

.update-card-selectable.is-selected {
  border-color: var(--accent);
  background: var(--accent-subtle-2);
}

.update-card-label {
  color: var(--fg-subtle);
  font-size: 11px;
}

.update-card-value {
  font-family: 'Consolas', 'Monaco', 'Courier New', monospace;
  font-size: 13px;
  font-weight: 600;
}

.update-card-value-row {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  min-height: 18px;
}

.update-card-state {
  color: var(--fg-muted);
  font-size: 11px;
  white-space: nowrap;
}

.update-spinner {
  width: 12px;
  height: 12px;
  border: 2px solid var(--accent-border);
  border-top-color: var(--accent);
  border-radius: 50%;
  animation: update-spin 0.8s linear infinite;
  flex: none;
}

@keyframes update-spin {
  to {
    transform: rotate(360deg);
  }
}

.update-status {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--fg-muted);
  font-size: 12.5px;
  line-height: 1.6;
}

.update-status p {
  margin: 0;
}

.update-status.is-busy {
  color: var(--fg);
}

.update-status.is-error {
  color: var(--danger);
}

.update-error-detail {
  margin: -6px 0 0;
  color: var(--fg-subtle);
  font-family: 'Consolas', 'Monaco', 'Courier New', monospace;
  font-size: 11px;
  line-height: 1.5;
  word-break: break-word;
}

.update-source {
  margin: -6px 0 0;
  color: var(--fg-subtle);
  font-family: 'Consolas', 'Monaco', 'Courier New', monospace;
  font-size: 11px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.update-source-row {
  margin: 0;
}

.update-source-label {
  margin-right: 4px;
}

.update-source-link {
  padding: 0;
  border: none;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: color 0.12s ease;
}

.update-source-link:hover,
.update-source-link:focus-visible {
  color: var(--accent);
}

.update-progress-bar {
  height: 4px;
  overflow: hidden;
  border-radius: 99px;
  background: var(--surface-3);
}

.update-progress-bar span {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--accent);
  transition: width 0.2s ease;
}

.update-progress-meta {
  display: flex;
  justify-content: space-between;
  margin-top: 6px;
  color: var(--fg-subtle);
  font-size: 11px;
}

.update-notes {
  padding-top: 12px;
  border-top: 1px solid var(--border);
}

.update-notes h4 {
  margin: 0 0 8px;
  color: var(--fg-muted);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.update-notes-body {
  max-height: 240px;
  overflow: auto;
  padding-right: 4px;
}

.update-notes-heading {
  margin: 10px 0 4px;
  color: var(--fg);
  font-size: 12px;
  font-weight: 600;
}

.update-notes-heading:first-child {
  margin-top: 0;
}

.update-notes-item,
.update-notes-text {
  position: relative;
  margin: 0 0 4px;
  padding-left: 14px;
  color: var(--fg-muted);
  font-size: 12.5px;
  line-height: 1.6;
}

.update-notes-item::before {
  content: '';
  position: absolute;
  top: 0.62em;
  left: 3px;
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: var(--fg-subtle);
}

.update-notes-text {
  padding-left: 0;
}

.update-muted {
  margin: 0;
  color: var(--fg-subtle);
  font-size: 12px;
}

.update-footer {
  align-items: center;
  flex-wrap: wrap;
}

.update-prerelease {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-right: auto;
  color: var(--fg-muted);
  font-size: 12px;
  cursor: pointer;
  user-select: none;
}

.update-prerelease input {
  width: 13px;
  height: 13px;
  margin: 0;
  accent-color: var(--accent);
}

.update-prerelease:has(input:disabled) {
  cursor: default;
  opacity: 0.6;
}

.update-prerelease-hint {
  color: var(--fg-subtle);
  font-size: 11px;
}
</style>
