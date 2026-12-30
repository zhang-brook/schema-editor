<script setup lang="ts">
import { computed, watchEffect, onMounted, onUnmounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { useEditorStore } from '@/stores/editor'
import { availableLocales, persistLocale } from '@/i18n/detection'
import type { SupportedLocale } from '@/i18n/detection'
import AppSelect from '@/components/ui/AppSelect.vue'
import type { SelectOption } from '@/components/ui/select-types'
import AppMenuBar from '@/components/toolbar/AppMenuBar.vue'
import ProjectBreadcrumb from '@/components/toolbar/ProjectBreadcrumb.vue'
import SaveStatusPill from '@/components/toolbar/SaveStatusPill.vue'
import AppearancePopover from '@/components/toolbar/AppearancePopover.vue'
import AppButton from '@/components/ui/AppButton.vue'
import SearchIcon from '@/components/icon/SearchIcon.vue'
import {
  appliedTitleBarMode,
  desktopPlatform,
  isDesktop,
} from '@/composables/useWindowChrome'
import { APP_NAME } from '@/utils/constants'

const store = useEditorStore()
const { locale } = useI18n()

/** Platform modifier label for keyboard shortcut hints */
const isMac = /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent || '')
const searchShortcut = isMac ? '⌘⇧F' : 'Ctrl+Shift+F'

/** Desktop chrome: the integrated mode merges the caption controls into this menu bar */
const integratedChrome = computed(
  () => isDesktop.value && appliedTitleBarMode.value === 'integrated',
)
const integratedMac = computed(() => integratedChrome.value && desktopPlatform.value === 'darwin')
const overlayControls = computed(
  () => integratedChrome.value && desktopPlatform.value !== 'darwin',
)
/** Native chrome: the window frame already shows the app icon and title, so the menu bar only keeps its menus */
const nativeChrome = computed(
  () => isDesktop.value && appliedTitleBarMode.value === 'native',
)

/** Project name for the window title, empty when unset */
const displayTitle = computed(() => store.projectName.trim())

/** Window title: project name - app name; app name only when no project name is set. A dot marker is added for unsaved changes */
watchEffect(() => {
  const base = displayTitle.value
    ? `${displayTitle.value} - ${APP_NAME}`
    : APP_NAME
  document.title = store.hasUnsavedChanges ? `● ${base}` : base
})

/** Git badge tooltip: repository URL + subdirectory used as the data source */
const gitBadgeTitle = computed(() => {
  const repo = store.gitRepo
  if (!repo) return ''
  return repo.subdir ? `${repo.webUrl} (${repo.subdir})` : repo.webUrl
})

function switchLocale(newLocale: SupportedLocale) {
  locale.value = newLocale
  persistLocale(newLocale)
  document.documentElement.lang = newLocale
}

const localeOptions = computed<SelectOption<SupportedLocale>[]>(() =>
  availableLocales.map(loc => ({ value: loc, label: loc.toUpperCase() })),
)

/** Check whether the event target is an editable element (input/textarea/contenteditable); native undo/redo should be used in such cases */
function isEditableTarget(e: KeyboardEvent): boolean {
  const el = e.target as HTMLElement | null
  if (!el) return false
  const tag = el.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (el.isContentEditable) return true
  return false
}

function onKeydown(e: KeyboardEvent) {
  const mod = e.ctrlKey || e.metaKey

  // Reload from disk (Alt/Option+R, only when a project is open)
  if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyR') {
    if (store.projectOpened) {
      e.preventDefault()
      store.reloadFromDisk()
    }
    return
  }
  // Open folder (common Ctrl/Cmd+O convention), invokes the directory picker
  if (mod && (e.key === 'o' || e.key === 'O')) {
    e.preventDefault()
    store.openProject()
    return
  }
  // Import via SQL (Ctrl/Cmd+I, only when a project is open)
  if (mod && !e.altKey && e.code === 'KeyI') {
    if (store.projectOpened) {
      e.preventDefault()
      store.openImportSqlModal()
    }
    return
  }
  // Global search (Ctrl/Cmd+Shift+F, only when a project is open)
  if (mod && e.shiftKey && e.code === 'KeyF') {
    if (store.projectOpened) {
      e.preventDefault()
      store.openGlobalSearch()
    }
    return
  }
  // Save to disk (Ctrl/Cmd+S, overrides the browser "Save page" shortcut)
  if (mod && !e.altKey && !e.shiftKey && (e.key === 's' || e.key === 'S')) {
    if (store.projectOpened) {
      e.preventDefault()
      void store.saveProjectWithFeedback()
    }
    return
  }
  // Close folder (Ctrl/Cmd+E, avoiding the browser-reserved Ctrl+W / Ctrl+Shift+W)
  if (mod && (e.key === 'e' || e.key === 'E')) {
    if (store.projectOpened) {
      e.preventDefault()
      void store.requestCloseProject()
    }
    return
  }
  // Undo/Redo shortcuts (only active when a project is open).
  // When focus is in an editable element such as an input/textarea, let the browser handle native undo/redo,
  // to avoid interception breaking undo/redo in scenarios such as the import SQL dialog.
  if (store.projectOpened && !isEditableTarget(e)) {
    if (mod && (e.key === 'z' || e.key === 'Z')) {
      e.preventDefault()
      if (e.shiftKey) store.redo()
      else store.undo()
    } else if (mod && (e.key === 'y' || e.key === 'Y')) {
      e.preventDefault()
      store.redo()
    }
  }
}

// Before closing the tab / refreshing: let the browser confirm natively when there are unsaved changes
// (with autosave off, disk contents lag behind the page, so leaving silently loses changes)
function onBeforeUnload(e: BeforeUnloadEvent) {
  if (!store.hasUnsavedChanges) return
  e.preventDefault()
  e.returnValue = ''
}

onMounted(() => {
  document.addEventListener('keydown', onKeydown)
  window.addEventListener('beforeunload', onBeforeUnload)
})

onUnmounted(() => {
  document.removeEventListener('keydown', onKeydown)
  window.removeEventListener('beforeunload', onBeforeUnload)
})
</script>

<template>
  <!-- ===== Top bar: brand + menus / breadcrumb / save pill + actions ===== -->
  <header
    class="menu-bar"
    :class="{
      'is-integrated': integratedChrome,
      'is-integrated-mac': integratedMac,
      'has-overlay-controls': overlayControls,
      'is-native': nativeChrome,
    }"
  >
    <AppMenuBar :show-brand="!nativeChrome" />

    <template v-if="store.projectOpened">
      <span class="tb-sep" aria-hidden="true"></span>
      <ProjectBreadcrumb />
    </template>

    <div class="menu-bar-right">
      <!-- Global search trigger: opens the search palette across tables, fields, indexes and comments -->
      <button
        v-if="store.projectOpened"
        type="button"
        class="search-trigger"
        :title="`${$t('globalSearch.title')} (${searchShortcut})`"
        @click="store.openGlobalSearch()"
      >
        <SearchIcon />
        <span class="search-trigger-label">{{ $t('globalSearch.title') }}</span>
        <kbd class="search-trigger-kbd">{{ searchShortcut }}</kbd>
      </button>

      <!-- Git repository mode: shows the data source repository and branch, click to open the repository page -->
      <a
        v-if="store.gitRepo"
        class="git-badge"
        :href="store.gitRepo.webUrl"
        target="_blank"
        rel="noopener noreferrer"
        :title="gitBadgeTitle"
      >{{ store.gitRepo.owner }}/{{ store.gitRepo.repo }}@{{ store.gitRepo.branch }}</a>

      <SaveStatusPill v-if="store.projectOpened" />

      <AppButton
        v-if="store.projectOpened"
        variant="primary"
        size="sm"
        :disabled="store.saveState.saving"
        :title="$t('toolbar.saveTitle')"
        @click="store.saveProjectWithFeedback()"
      >{{ store.gitRepo ? $t('toolbar.commit') : $t('toolbar.saveAll') }}</AppButton>

      <AppearancePopover />

      <AppSelect
        class="locale-select"
        variant="plain"
        size="sm"
        :title="$t('toolbar.language')"
        :model-value="locale"
        :options="localeOptions"
        @update:model-value="switchLocale($event as SupportedLocale)"
      />
    </div>
  </header>
</template>

<style scoped>
.menu-bar {
  display: flex;
  align-items: center;
  gap: 2px;
  height: 46px;
  padding: 0 12px 0 4px;
  background: var(--surface);
  border-bottom: 1px solid var(--border);
  flex-shrink: 0;
  user-select: none;
  position: relative;
}

/* Integrated desktop chrome: the bar doubles as the window drag region and reserves space for caption controls */
.menu-bar.is-integrated {
  -webkit-app-region: drag;
}

/* Scoped styles do not reach child components, so :deep is required for the
   menu bar buttons, selects and popover triggers rendered by AppMenuBar etc. */
.menu-bar.is-integrated :deep(button),
.menu-bar.is-integrated :deep(a),
.menu-bar.is-integrated :deep(input),
.menu-bar.is-integrated :deep(select),
.menu-bar.is-integrated :deep(label) {
  -webkit-app-region: no-drag;
}

.menu-bar.is-integrated-mac {
  padding-left: 66px;
}

.menu-bar.has-overlay-controls {
  padding-right: 150px;
}

/* Native chrome: start the menus with a small inset now that the branding block is gone */
.menu-bar.is-native {
  padding-left: 10px;
}

/* Thin divider between the menus and the breadcrumb */
.tb-sep {
  flex: none;
  width: 1px;
  height: 18px;
  margin: 0 6px 0 8px;
  background: var(--border);
}

.menu-bar-right {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
  min-width: 0;
}

/* Global search trigger: compact command-palette style button in the top bar */
.search-trigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: var(--control-h-sm);
  padding: 0 8px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface-2);
  color: var(--fg-muted);
  font-family: inherit;
  font-size: 11.5px;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 0.12s ease, color 0.12s ease, background 0.12s ease;
}

.search-trigger:hover {
  border-color: var(--border-strong);
  background: var(--surface-3);
  color: var(--fg);
}

.search-trigger:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}

.search-trigger-label {
  flex: none;
}

.search-trigger-kbd {
  flex: none;
  padding: 1px 5px;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--surface);
  color: var(--fg-subtle);
  font-family: var(--font-mono);
  font-size: 10px;
  line-height: 1.4;
}

/* Git data source badge: repository and branch */
.git-badge {
  display: inline-flex;
  align-items: center;
  max-width: 220px;
  padding: 2px 8px;
  border: 1px solid var(--accent-border);
  border-radius: var(--radius-pill);
  background: var(--accent-subtle);
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 11px;
  text-decoration: none;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  transition: background 0.12s ease;
}

.git-badge:hover {
  background: var(--accent-subtle-2);
}
</style>