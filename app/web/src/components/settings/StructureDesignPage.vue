<script setup lang="ts">
import { ref, onBeforeUnmount } from 'vue'
import { useEditorStore } from '@/stores/editor'
import EditorSidebar from '@/components/structure/EditorSidebar.vue'
import TableTabs from '@/components/structure/TableTabs.vue'
import SchemaConfigPanel from '@/components/structure/SchemaConfigPanel.vue'
import TableEditor from '@/components/structure/TableEditor.vue'
import SqlPreview from '@/components/structure/SqlPreview.vue'

const store = useEditorStore()

// ===== Draggable divider between the left menu and the right panel =====
const SIDEBAR_WIDTH_KEY = 'schema-editor.structureSidebarWidth'
const MIN_W = 180
const MAX_W = 480

function loadSidebarWidth(): number {
  const stored = Number(localStorage.getItem(SIDEBAR_WIDTH_KEY))
  return Number.isFinite(stored) && stored >= MIN_W && stored <= MAX_W ? stored : 250
}

const sidebarWidth = ref(loadSidebarWidth())
const resizing = ref(false)
let startX = 0
let startW = 0

function startResize(e: MouseEvent) {
  e.preventDefault()
  startX = e.clientX
  startW = sidebarWidth.value
  resizing.value = true
  document.body.style.cursor = 'col-resize'
  document.body.style.userSelect = 'none'
  window.addEventListener('mousemove', onResizeMove)
  window.addEventListener('mouseup', stopResize)
}

function onResizeMove(e: MouseEvent) {
  const delta = e.clientX - startX
  let w = startW + delta
  w = Math.max(MIN_W, Math.min(MAX_W, w))
  sidebarWidth.value = w
}

function stopResize() {
  if (!resizing.value) return
  resizing.value = false
  document.body.style.cursor = ''
  document.body.style.userSelect = ''
  window.removeEventListener('mousemove', onResizeMove)
  window.removeEventListener('mouseup', stopResize)
  localStorage.setItem(SIDEBAR_WIDTH_KEY, String(sidebarWidth.value))
}

// ===== Right-docked SQL preview: collapsible + resizable, open/width remembered =====
const SQL_DOCK_OPEN_KEY = 'schema-editor.sqlDockOpen'
const SQL_DOCK_WIDTH_KEY = 'schema-editor.sqlDockWidth'
const DOCK_MIN_W = 300
const DOCK_MAX_W = 680
const DOCK_DEFAULT_W = 420
/** Narrower windows start with the dock folded so the field table keeps its room */
const DOCK_DEFAULT_OPEN_VIEWPORT = 1280

function loadDockOpen(): boolean {
  const stored = localStorage.getItem(SQL_DOCK_OPEN_KEY)
  if (stored === '1') return true
  if (stored === '0') return false
  return typeof window === 'undefined' ? true : window.innerWidth >= DOCK_DEFAULT_OPEN_VIEWPORT
}

function loadDockWidth(): number {
  const stored = Number(localStorage.getItem(SQL_DOCK_WIDTH_KEY))
  return Number.isFinite(stored) && stored >= DOCK_MIN_W && stored <= DOCK_MAX_W ? stored : DOCK_DEFAULT_W
}

const sqlDockOpen = ref(loadDockOpen())
const sqlDockWidth = ref(loadDockWidth())
const dockResizing = ref(false)
let dockStartX = 0
let dockStartW = 0

function toggleSqlDock() {
  sqlDockOpen.value = !sqlDockOpen.value
  localStorage.setItem(SQL_DOCK_OPEN_KEY, sqlDockOpen.value ? '1' : '0')
}

function startDockResize(e: MouseEvent) {
  e.preventDefault()
  dockStartX = e.clientX
  dockStartW = sqlDockWidth.value
  dockResizing.value = true
  document.body.style.cursor = 'col-resize'
  document.body.style.userSelect = 'none'
  window.addEventListener('mousemove', onDockResizeMove)
  window.addEventListener('mouseup', stopDockResize)
}

function onDockResizeMove(e: MouseEvent) {
  // The dock sits on the right edge, so dragging left widens it
  const next = dockStartW - (e.clientX - dockStartX)
  sqlDockWidth.value = Math.max(DOCK_MIN_W, Math.min(DOCK_MAX_W, next))
}

function stopDockResize() {
  if (!dockResizing.value) return
  dockResizing.value = false
  document.body.style.cursor = ''
  document.body.style.userSelect = ''
  window.removeEventListener('mousemove', onDockResizeMove)
  window.removeEventListener('mouseup', stopDockResize)
  localStorage.setItem(SQL_DOCK_WIDTH_KEY, String(sqlDockWidth.value))
}

onBeforeUnmount(() => {
  stopResize()
  stopDockResize()
})
</script>

<template>
  <!-- Schema structure design: left tree navigation + draggable divider + right edit panel (+ SQL dock) -->
  <div class="ps-structure" :style="{ '--sidebar-width': sidebarWidth + 'px' }">
    <EditorSidebar />
    <div
      class="ps-resizer"
      :class="{ active: resizing }"
      @mousedown="startResize"
      :title="$t('settings.resizeHint')"
    ></div>
    <div class="ps-structure-content">
      <TableTabs />
      <div class="ps-structure-workspace" :style="{ '--sql-dock-width': sqlDockWidth + 'px' }">
        <div class="ps-structure-body">
          <SchemaConfigPanel v-if="store.currentSchema && store.selectedTableIdx === -1" />
          <TableEditor v-else-if="store.currentTable" />
          <div v-else class="ps-empty">
            <p>{{ $t('settings.structureEmpty') }}</p>
          </div>
        </div>
        <template v-if="store.currentTable">
          <div
            v-if="sqlDockOpen"
            class="ps-dock-resizer"
            :class="{ active: dockResizing }"
            @mousedown="startDockResize"
            :title="$t('sqlPreview.resizeHint')"
          ></div>
          <SqlPreview :collapsed="!sqlDockOpen" @toggle="toggleSqlDock" />
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ps-structure {
  display: flex;
  flex: 1;
  width: 100%;
  min-height: 0;
  overflow: hidden;
}

/* Draggable divider bar between the left menu and the right panel */
.ps-resizer {
  flex-shrink: 0;
  width: 5px;
  cursor: col-resize;
  background: transparent;
  position: relative;
  transition: background .15s ease;
}

.ps-resizer:hover,
.ps-resizer.active {
  background: var(--accent-subtle);
}

.ps-resizer::after {
  content: "";
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  width: 2px;
  height: 32px;
  border-radius: var(--radius-pill);
  background: var(--border-strong);
  opacity: 0;
  transition: opacity .15s ease;
}

.ps-resizer:hover::after,
.ps-resizer.active::after {
  opacity: 1;
}

.ps-structure-content {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

/* Tab bar stays fixed at the top; below it the scrollable edit area and the SQL dock sit side by side */
.ps-structure-workspace {
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
}

.ps-structure-body {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: auto;
  padding: 16px;
}

.ps-empty {
  flex: 1;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--fg-subtle);
  font-size: 13px;
}

/* Draggable divider between the edit area and the SQL dock */
.ps-dock-resizer {
  flex-shrink: 0;
  width: 5px;
  margin-left: -5px;
  cursor: col-resize;
  position: relative;
  z-index: 5;
  transition: background .15s ease;
}

.ps-dock-resizer:hover,
.ps-dock-resizer.active {
  background: var(--accent-subtle);
}

.ps-dock-resizer::after {
  content: "";
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  width: 2px;
  height: 32px;
  border-radius: var(--radius-pill);
  background: var(--border-strong);
  opacity: 0;
  transition: opacity .15s ease;
}

.ps-dock-resizer:hover::after,
.ps-dock-resizer.active::after {
  opacity: 1;
}
</style>