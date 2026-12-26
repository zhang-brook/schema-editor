<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { PopoverRoot, PopoverTrigger, PopoverPortal, PopoverContent } from 'reka-ui'
import { useEditorStore } from '@/stores/editor'
import { useTheme } from '@/composables/useTheme'
import { useDensity } from '@/composables/useDensity'
import type { DensityPreference } from '@/composables/useDensity'
import {
  isDesktop,
  restartApp,
  selectedTitleBarMode,
  setTitleBarMode,
  titleBarRestartRequired,
} from '@/composables/useWindowChrome'
import type { DesktopTitleBarMode } from 'schema-editor-bridge'
import PaletteIcon from '@/components/icon/PaletteIcon.vue'
import SegmentedSwitch from '@/components/ui/SegmentedSwitch.vue'
import AppButton from '@/components/ui/AppButton.vue'
import { getTheme, listThemes, themeRegistry, type ThemeManifest } from '@/theme'

/**
 * Appearance popover: theme picker (follow system + registered theme packs),
 * interface density and, on desktop, the window title bar mode.
 */
interface ThemeOption {
  id: string
  name: string
  description: string
  swatch: { bg: string; accent: string; live: string }
}

const store = useEditorStore()
const { t } = useI18n()
const { preference: themePreference, resolved, setTheme } = useTheme()
const { preference: densityPreference, setDensity } = useDensity()

const systemThemes = themeRegistry.getSystemThemes()

/** Swatch shown for "follow system": the colors of the theme currently in effect */
const systemSwatch = computed(() => {
  const theme = getTheme(resolved.value === 'dark' ? systemThemes.dark : systemThemes.light)
  return theme?.swatch ?? { bg: '#eef1f6', accent: '#2563d4', live: '#3ddc97' }
})

function optionOf(theme: ThemeManifest): ThemeOption {
  return { id: theme.id, name: theme.name, description: theme.description, swatch: theme.swatch }
}

/** Picker entries: follow-system first, then every visible registered theme pack in registration order */
const themeOptions = computed<ThemeOption[]>(() => {
  const lightName = getTheme(systemThemes.light)?.name ?? ''
  const darkName = getTheme(systemThemes.dark)?.name ?? ''
  const fallback = lightName === darkName ? lightName : `${lightName} / ${darkName}`
  return [
    {
      id: 'system',
      name: t('toolbar.themeSystem'),
      description: t('toolbar.themeSystemDesc', { light: lightName, dark: darkName }) || fallback,
      swatch: systemSwatch.value,
    },
    ...listThemes().filter(theme => !theme.hidden).map(optionOf),
  ]
})

function swatchStyle(option: ThemeOption) {
  const { bg, accent, live } = option.swatch
  return { background: `linear-gradient(135deg, ${bg} 0 34%, ${accent} 34% 67%, ${live} 67% 100%)` }
}

function onThemeSelect(id: string) {
  if (id !== themePreference.value) setTheme(id)
}

const densitySegments = computed(() => [
  { value: 'compact', label: t('toolbar.densityCompact') },
  { value: 'normal', label: t('toolbar.densityNormal') },
  { value: 'relaxed', label: t('toolbar.densityRelaxed') },
])

function onDensityChange(value: string) {
  setDensity(value as DensityPreference)
}

const titleBarOptions = computed(() => [
  { value: 'integrated', label: t('toolbar.titleBarIntegrated') },
  { value: 'native', label: t('toolbar.titleBarNative') },
])

function onTitleBarModeChange(value: string) {
  void setTitleBarMode(value as DesktopTitleBarMode)
}

const restarting = ref(false)

async function onRestartApp() {
  if (store.hasUnsavedChanges || restarting.value) return
  restarting.value = true
  try {
    await restartApp()
  } finally {
    restarting.value = false
  }
}
</script>

<template>
  <PopoverRoot>
    <PopoverTrigger class="appearance-btn" type="button" :title="$t('toolbar.theme')">
      <PaletteIcon />
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent class="tool-popover tool-popover--wide" align="end" :side-offset="6">
        <div class="tool-popover-title">{{ $t('toolbar.theme') }}</div>

        <button
          v-for="option in themeOptions"
          :key="option.id"
          type="button"
          class="theme-option"
          :class="{ active: themePreference === option.id }"
          :aria-pressed="themePreference === option.id"
          @click="onThemeSelect(option.id)"
        >
          <span class="theme-swatch" :style="swatchStyle(option)" aria-hidden="true"></span>
          <span class="theme-info">
            <b>{{ option.name }}</b>
            <em>{{ option.description }}</em>
          </span>
          <svg class="theme-check" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M5 12.5l4.5 4.5L19 7" />
          </svg>
        </button>
        <p class="tool-popover-note">{{ $t('toolbar.themeNote') }}</p>

        <div class="tool-popover-sep"></div>

        <div class="tool-popover-row">
          <span class="tool-popover-row-label">{{ $t('toolbar.density') }}</span>
          <SegmentedSwitch
            :model-value="densityPreference"
            :options="densitySegments"
            @update:model-value="onDensityChange"
          />
        </div>

        <template v-if="isDesktop">
          <div class="tool-popover-sep"></div>
          <div class="tool-popover-row">
            <span class="tool-popover-row-label">{{ $t('toolbar.titleBar') }}</span>
            <SegmentedSwitch
              :model-value="selectedTitleBarMode"
              :options="titleBarOptions"
              @update:model-value="onTitleBarModeChange"
            />
          </div>
          <p class="tool-popover-hint">{{ $t('toolbar.titleBarHint') }}</p>
          <div v-if="titleBarRestartRequired" class="tool-popover-restart">
            <span class="tool-popover-restart-text">
              {{ store.hasUnsavedChanges ? $t('toolbar.titleBarRestartUnsaved') : $t('toolbar.titleBarRestartNotice') }}
            </span>
            <AppButton
              variant="primary"
              size="sm"
              :disabled="store.hasUnsavedChanges || restarting"
              @click="onRestartApp"
            >{{ $t('toolbar.restartApp') }}</AppButton>
          </div>
        </template>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>

<style scoped>
.appearance-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 26px;
  height: 26px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: var(--radius);
  background: transparent;
  color: var(--fg-muted);
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease, border-color 0.12s ease;
}

.appearance-btn:hover,
.appearance-btn[data-state='open'] {
  background: var(--surface-3);
  color: var(--fg);
}

.appearance-btn:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}

.theme-option {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 8px;
  border: 1px solid transparent;
  border-radius: var(--radius);
  background: transparent;
  color: var(--fg);
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  transition: background 0.12s ease, border-color 0.12s ease;
}

.theme-option:hover {
  background: var(--surface-2);
}

.theme-option:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}

.theme-option.active {
  background: var(--surface-2);
  border-color: var(--border);
}

.theme-swatch {
  width: 22px;
  height: 22px;
  border-radius: 6px;
  border: 1px solid color-mix(in srgb, var(--fg) 25%, transparent);
  flex: none;
}

.theme-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.theme-info b {
  font-size: 12.5px;
  font-weight: 600;
}

.theme-info em {
  font-style: normal;
  font-size: 11px;
  color: var(--fg-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.theme-check {
  flex: none;
  color: var(--accent);
  opacity: 0;
}

.theme-option.active .theme-check {
  opacity: 1;
}
</style>