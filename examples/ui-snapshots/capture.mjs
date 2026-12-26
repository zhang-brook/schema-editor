#!/usr/bin/env node
// Captures the key UI screens of the desktop shell over CDP into a folder, for before/after comparison.
// Usage: node examples/ui-snapshots/capture.mjs --out .fixtures/ui-snapshots/phase1 --theme light
// `--theme` accepts `light` / `dark` (the app's current system light / dark default theme) or any registered theme id (e.g. `paper`)
import { execFileSync, spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(scriptDir, '..', '..')
const desktopDir = join(repoRoot, 'app', 'desktop')
const webDir = join(repoRoot, 'app', 'web')
const projectDir = join(repoRoot, '.fixtures', 'ui-snapshots', 'project')
const profileDir = join(repoRoot, '.fixtures', 'ui-snapshots', 'profile')
const port = 9413
const devServerUrl = 'http://localhost:6842'

const argText = (name, fallback) => {
  const index = process.argv.indexOf(`--${name}`)
  return index === -1 ? fallback : process.argv[index + 1]
}

const outDir = resolve(repoRoot, argText('out', '.fixtures/ui-snapshots/current'))
const theme = argText('theme', 'light')
const onlyScreens = argText('screens', '')
const preset = argText('preset', 'standard')
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

const ALL_SCREENS = [
  { name: 'structure', width: 1920, height: 1080, setup: '' },
  { name: 'structure-narrow', width: 1360, height: 900, setup: '' },
  {
    name: 'structure-detail',
    width: 1360,
    height: 1500,
    setup: `document.querySelectorAll('.fields-table tbody tr.data-row')[6]?.querySelector('.expand-btn')?.click()`
  },
  { name: 'settings-project', width: 1920, height: 1080, setup: `store.selectSettingsTab('project')` },
  { name: 'settings-version', width: 1920, height: 1080, setup: `store.selectSettingsTab('version')` },
  {
    name: 'modal-addfield',
    width: 1920,
    height: 1080,
    setup: `store.selectSettingsTab('structure'); store.openAddFieldModal(0, 3, 'normal')`
  }
]
const screens = onlyScreens ? ALL_SCREENS.filter((screen) => onlyScreens.split(',').includes(screen.name)) : ALL_SCREENS

console.log('generating demo project…')
execFileSync(process.execPath, [join(repoRoot, 'examples', 'readme-screenshot', 'create-project.mjs'), '--out', projectDir], {
  cwd: repoRoot,
  stdio: 'inherit'
})
mkdirSync(outDir, { recursive: true })

rmSync(profileDir, { recursive: true, force: true })
mkdirSync(profileDir, { recursive: true })
writeFileSync(join(profileDir, 'recent-folders.json'), JSON.stringify({ folders: [projectDir] }, null, 2), 'utf8')

let devServer
let devServerTail = ''
async function ensureDevServer() {
  try {
    const response = await fetch(devServerUrl)
    if (response.ok) return
  } catch {
    // not running yet
  }
  console.log('starting Vite dev server…')
  devServer = spawn(process.execPath, [join(webDir, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', '6842', '--strictPort'], {
    cwd: webDir,
    stdio: ['ignore', 'ignore', 'pipe']
  })
  devServer.stderr.on('data', (chunk) => {
    devServerTail = (devServerTail + String(chunk)).slice(-2000)
  })
  const deadline = Date.now() + 60000
  while (Date.now() < deadline) {
    try {
      const response = await fetch(devServerUrl)
      if (response.ok) return
    } catch {
      // not up yet
    }
    await sleep(300)
  }
  throw new Error(`dev server did not start${devServerTail ? `: ${devServerTail}` : ''}`)
}

await ensureDevServer()

const electronPath = createRequire(join(desktopDir, 'package.json'))('electron')
const electronEnv = { ...process.env }
delete electronEnv.ELECTRON_RUN_AS_NODE
const child = spawn(electronPath, ['.', `--user-data-dir=${profileDir}`, `--remote-debugging-port=${port}`], {
  cwd: desktopDir,
  stdio: ['ignore', 'ignore', 'pipe'],
  env: electronEnv
})
let tail = ''
child.stderr.on('data', (chunk) => {
  tail = (tail + String(chunk)).slice(-4000)
})

async function waitForTarget(timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`)
      const targets = await response.json()
      const page = targets.find(
        (target) => target.type === 'page' && target.webSocketDebuggerUrl && target.url.includes('localhost:6842')
      )
      if (page !== undefined) return page.webSocketDebuggerUrl
    } catch {
      // not up yet
    }
    await sleep(250)
  }
  throw new Error('CDP target not found')
}

function connect(wsUrl) {
  return new Promise((resolvePromise, rejectPromise) => {
    const ws = new WebSocket(wsUrl)
    const pending = new Map()
    let nextId = 1
    ws.onopen = () =>
      resolvePromise({
        send: (method, params = {}) =>
          new Promise((resolveSend, rejectSend) => {
            const id = nextId
            nextId += 1
            pending.set(id, { resolveSend, rejectSend })
            ws.send(JSON.stringify({ id, method, params }))
          }),
        close: () => ws.close()
      })
    ws.onerror = () => rejectPromise(new Error('CDP websocket failed'))
    ws.onmessage = (event) => {
      const message = JSON.parse(event.data)
      const entry = pending.get(message.id)
      if (entry === undefined) return
      pending.delete(message.id)
      if (message.error) entry.rejectSend(new Error(message.error.message))
      else entry.resolveSend(message.result)
    }
  })
}

async function main() {
  const wsUrl = await waitForTarget(90000)
  const cdp = await connect(wsUrl)
  const evaluate = async (expression) => {
    const response = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (response.exceptionDetails !== undefined) {
      throw new Error(`page error: ${response.exceptionDetails.text} ${response.exceptionDetails.exception?.description ?? ''}`)
    }
    return response.result.value
  }
  await cdp.send('Runtime.enable')
  await cdp.send('Page.enable')

  const waitFor = async (expression, timeoutMs, label) => {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      if (await evaluate(expression)) return true
      await sleep(250)
    }
    throw new Error(`${label} never appeared`)
  }

  await waitFor(`document.querySelector('.menu-bar') !== null`, 60000, 'menu bar')
  await evaluate(`(() => {
    localStorage.setItem('schema-editor-locale', 'en')
    localStorage.setItem('schema-editor.theme', ${JSON.stringify(theme)})
    localStorage.setItem('schema-editor.structureSidebarWidth', '250')
    localStorage.setItem('schema-editor.fieldTablePreset', ${JSON.stringify(preset)})
    return true
  })()`)
  await evaluate(`location.reload()`)
  await waitFor(`document.querySelector('.menu-bar') !== null`, 60000, 'menu bar after reload')

  // Open the demo project through the real desktop file-system bridge once.
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false, screenWidth: 1920, screenHeight: 1080 })
  const opened = await evaluate(`(async () => {
    const bridge = window.schemaEditorDesktop
    if (!bridge) return 'no bridge'
    const { DesktopDirectoryHandle } = await import('/src/platform/desktop-fsa.ts')
    const root = await bridge.openRecentFolder(${JSON.stringify(projectDir)})
    if (!root) return 'no root'
    const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia
    const store = pinia._s.get('editor')
    await store.openProjectFromHandle(new DesktopDirectoryHandle(bridge, root))
    store.selectTable(0, 3)
    return 'ok'
  })()`)
  if (opened !== 'ok') throw new Error(`open project failed: ${opened}`)
  await waitFor(`document.querySelectorAll('.fields-table tbody tr').length >= 15`, 30000, 'orders fields')

  for (const screen of screens) {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: screen.width,
      height: screen.height,
      deviceScaleFactor: 1,
      mobile: false,
      screenWidth: screen.width,
      screenHeight: screen.height
    })
    if (screen.setup) await evaluate(`(() => { const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia; const store = pinia._s.get('editor'); ${screen.setup}; return true })()`)
    await sleep(3000)
    const result = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false })
    const file = join(outDir, `${screen.name}.png`)
    writeFileSync(file, Buffer.from(result.data, 'base64'))
    console.log(`saved ${file}`)
  }
  cdp.close()
}

try {
  await main()
} catch (error) {
  console.error(`ui snapshots: ${error instanceof Error ? error.message : String(error)}`)
  if (tail.trim() !== '') console.error(tail)
  process.exitCode = 1
} finally {
  child.kill()
  devServer?.kill()
  await sleep(800)
  try {
    rmSync(profileDir, { recursive: true, force: true })
  } catch {
    // profile files live in .fixtures/ anyway
  }
}