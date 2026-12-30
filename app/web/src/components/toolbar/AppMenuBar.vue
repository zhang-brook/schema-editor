<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  DropdownMenuRoot,
  DropdownMenuTrigger,
  DropdownMenuPortal,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
} from 'reka-ui'
import { useEditorStore } from '@/stores/editor'
import logoUrl from '@/assets/logo.svg'
import AboutModal from '@/components/modal/AboutModal.vue'
import { APP_NAME, GITHUB_REPO_URL, GITHUB_ISSUE_URL, changelogUrl } from '@/utils/constants'
import { APP_VERSION } from '@/utils/build-info'
import { folderLabel, useRecentFolders } from '@/composables/useRecentFolders'
import { useDesktopUpdate } from '@/composables/useDesktopUpdate'

/** Brand block (hidden under native window chrome) and the File / Edit / Help menus in the top bar */
defineProps<{
  showBrand: boolean
}>()

const store = useEditorStore()
const { t } = useI18n()
const {
  supported: recentFoldersSupported,
  recentFolders,
  refresh: refreshRecentFolders,
  open: openRecentFolder,
  remove: removeRecentFolder,
} = useRecentFolders()
const { supported: updateSupported, check: checkForUpdates } = useDesktopUpdate()

const isMac = /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent || '')
const showAboutModal = ref(false)

/** Refresh the recent list when the menu opens, ensuring folders opened in this session appear immediately */
function onFileMenuOpen(open: boolean) {
  if (open) void refreshRecentFolders()
}
</script>

<template>
  <div class="menu-bar-left">
    <template v-if="showBrand">
      <img :src="logoUrl" alt="Logo" class="menu-bar-logo" />
      <span class="menu-bar-brand">{{ APP_NAME }}</span>
    </template>

    <nav class="menubar" :aria-label="t('menu.file')">
      <!-- File Menu -->
      <DropdownMenuRoot @update:open="onFileMenuOpen">
        <DropdownMenuTrigger class="menu-item" type="button">{{ $t('menu.file') }}</DropdownMenuTrigger>
        <DropdownMenuPortal>
          <DropdownMenuContent class="menu-dropdown" align="start" :side-offset="6">
            <DropdownMenuItem
              class="menu-dropdown-item"
              :disabled="store.projectOpened"
              @select="store.openProject()"
            >
              <span>{{ $t('toolbar.openFolder') }}</span>
              <span class="menu-shortcut">{{ isMac ? '⌘O' : 'Ctrl+O' }}</span>
            </DropdownMenuItem>
            <DropdownMenuSub v-if="recentFoldersSupported">
              <DropdownMenuSubTrigger class="menu-dropdown-item" :disabled="store.projectOpened">
                <span>{{ $t('toolbar.recentFolders') }}</span>
                <span class="menu-shortcut">›</span>
              </DropdownMenuSubTrigger>
              <DropdownMenuPortal>
                <DropdownMenuSubContent class="menu-dropdown recent-folders-menu" :side-offset="4">
                  <DropdownMenuItem v-if="!recentFolders.length" class="menu-dropdown-item" disabled>
                    {{ $t('toolbar.recentFoldersEmpty') }}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    v-for="folder in recentFolders"
                    :key="folder"
                    class="menu-dropdown-item recent-folder-item"
                    @select="openRecentFolder(folder)"
                  >
                    <span class="recent-folder-text">
                      <span class="recent-folder-name">{{ folderLabel(folder) }}</span>
                      <span class="recent-folder-path">{{ folder }}</span>
                    </span>
                    <button
                      class="recent-folder-remove"
                      type="button"
                      :title="$t('toolbar.removeRecentFolder')"
                      :aria-label="$t('toolbar.removeRecentFolder')"
                      @pointerdown.stop.prevent
                      @pointerup.stop.prevent
                      @click.stop="removeRecentFolder(folder)"
                    >×</button>
                  </DropdownMenuItem>
                </DropdownMenuSubContent>
              </DropdownMenuPortal>
            </DropdownMenuSub>
            <DropdownMenuItem
              class="menu-dropdown-item"
              :disabled="store.projectOpened"
              @select="store.openGitRepoModal()"
            >
              <span>{{ $t('toolbar.openGitRepo') }}</span>
            </DropdownMenuItem>
            <DropdownMenuItem class="menu-dropdown-item" @select="store.saveProjectWithFeedback()">
              <span>{{ $t('toolbar.save') }}</span>
              <span class="menu-shortcut">{{ isMac ? '⌘S' : 'Ctrl+S' }}</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              class="menu-dropdown-item"
              :disabled="!store.projectOpened"
              @select="store.requestCloseProject()"
            >
              <span>{{ $t('toolbar.closeFolder') }}</span>
              <span class="menu-shortcut">{{ isMac ? '⌘E' : 'Ctrl+E' }}</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator class="menu-separator" />
            <DropdownMenuItem
              class="menu-dropdown-item"
              :disabled="!store.projectOpened"
              @select="store.openImportSqlModal()"
            >
              <span>{{ $t('toolbar.importSql') }}</span>
              <span class="menu-shortcut">{{ isMac ? '⌘I' : 'Ctrl+I' }}</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator class="menu-separator" />
            <DropdownMenuItem
              class="menu-dropdown-item"
              :disabled="!store.projectOpened"
              @select="store.reloadFromDisk()"
            >
              <span>{{ store.gitRepo ? $t('toolbar.reloadFromRepo') : $t('toolbar.reloadFromDisk') }}</span>
              <span class="menu-shortcut">{{ isMac ? '⌥R' : 'Alt+R' }}</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenuPortal>
      </DropdownMenuRoot>

      <!-- Edit Menu -->
      <DropdownMenuRoot>
        <DropdownMenuTrigger class="menu-item" type="button">{{ $t('menu.edit') }}</DropdownMenuTrigger>
        <DropdownMenuPortal>
          <DropdownMenuContent class="menu-dropdown" align="start" :side-offset="6">
            <DropdownMenuItem
              class="menu-dropdown-item"
              :disabled="!store.canUndo"
              @select="store.undo()"
            >
              <span>{{ $t('history.undo') }}</span>
              <span class="menu-shortcut">{{ isMac ? '⌘Z' : 'Ctrl+Z' }}</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              class="menu-dropdown-item"
              :disabled="!store.canRedo"
              @select="store.redo()"
            >
              <span>{{ $t('history.redo') }}</span>
              <span class="menu-shortcut">{{ isMac ? '⌘⇧Z' : 'Ctrl+Shift+Z / Ctrl+Y' }}</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator class="menu-separator" />
            <DropdownMenuItem
              class="menu-dropdown-item"
              :disabled="!store.projectOpened"
              @select="store.openGlobalSearch()"
            >
              <span>{{ $t('globalSearch.title') }}</span>
              <span class="menu-shortcut">{{ isMac ? '⌘⇧F' : 'Ctrl+Shift+F' }}</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenuPortal>
      </DropdownMenuRoot>

      <!-- Help Menu -->
      <DropdownMenuRoot>
        <DropdownMenuTrigger class="menu-item" type="button">{{ $t('menu.help') }}</DropdownMenuTrigger>
        <DropdownMenuPortal>
          <DropdownMenuContent class="menu-dropdown" align="start" :side-offset="6">
            <DropdownMenuItem as-child class="menu-dropdown-item">
              <a :href="GITHUB_REPO_URL" target="_blank" rel="noopener noreferrer">{{ $t('toolbar.github') }}</a>
            </DropdownMenuItem>
            <DropdownMenuItem as-child class="menu-dropdown-item">
              <a :href="GITHUB_ISSUE_URL" target="_blank" rel="noopener noreferrer">{{ $t('toolbar.reportIssue') }}</a>
            </DropdownMenuItem>
            <DropdownMenuSeparator class="menu-separator" />
            <DropdownMenuItem as-child class="menu-dropdown-item">
              <a :href="changelogUrl(APP_VERSION)" target="_blank" rel="noopener noreferrer">{{ $t('toolbar.changelog') }}</a>
            </DropdownMenuItem>
            <DropdownMenuSeparator class="menu-separator" />
            <DropdownMenuItem
              v-if="updateSupported"
              class="menu-dropdown-item"
              @select="checkForUpdates()"
            >
              {{ $t('update.check') }}
            </DropdownMenuItem>
            <DropdownMenuItem class="menu-dropdown-item" @select="showAboutModal = true">
              {{ $t('toolbar.about') }}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenuPortal>
      </DropdownMenuRoot>
    </nav>
  </div>

  <AboutModal :visible="showAboutModal" @close="showAboutModal = false" />
</template>

<style scoped>
.menu-bar-left {
  display: flex;
  align-items: center;
  min-width: 0;
}

.menu-bar-logo {
  height: 22px;
  aspect-ratio: 1;
  margin: 0 8px 0 10px;
  flex: none;
}

.menu-bar-brand {
  font-size: 13.5px;
  font-weight: 600;
  letter-spacing: -0.01em;
  color: var(--fg);
  margin-right: 10px;
  white-space: nowrap;
}

.menubar {
  display: flex;
  align-items: center;
  gap: 1px;
}

.menu-item {
  font-size: 12.5px;
  height: 26px;
  padding: 0 8px;
  border-radius: var(--radius);
  color: var(--fg-muted);
}

.menu-item:hover,
.menu-item[data-state='open'] {
  background: var(--surface-3);
  color: var(--fg);
}

/* ===== Recently opened folders ===== */
.recent-folders-menu {
  min-width: 280px;
  max-width: 440px;
}

.recent-folder-item {
  gap: 10px;
  padding-right: 8px;
}

.recent-folder-text {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  gap: 1px;
}

.recent-folder-name {
  overflow: hidden;
  text-overflow: ellipsis;
}

.recent-folder-path {
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 11px;
  color: var(--fg-subtle);
}

.recent-folder-remove {
  flex-shrink: 0;
  width: 20px;
  height: 20px;
  padding: 0;
  border: none;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--fg-subtle);
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
}

.recent-folder-remove:hover {
  background: var(--surface-3);
  color: var(--danger);
}
</style>