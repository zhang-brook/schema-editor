/**
 * Bundle the CLI into a single executable ESM file: dist/cli.mjs.
 *
 * Uses rolldown, which is already part of the workspace toolchain (vite dependency), so the CLI needs no extra build dependency.
 * The bundle inlines schema-editor-core sources and the generated JSON Schemas; runtime dependencies: none.
 */
import { createRequire } from 'node:module'
import { chmod, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const packageRoot = path.resolve(here, '..')
const repoRoot = path.resolve(packageRoot, '../..')

async function loadRolldown() {
  const rootRequire = createRequire(path.join(repoRoot, 'package.json'))
  // vitest (root devDependency) links vite, and vite links rolldown
  const vitestRequire = createRequire(rootRequire.resolve('vitest/package.json'))
  const viteRequire = createRequire(vitestRequire.resolve('vite'))
  const entry = viteRequire.resolve('rolldown')
  return import(pathToFileURL(entry).href)
}

const { rolldown } = await loadRolldown()

const bundle = await rolldown({
  input: path.join(packageRoot, 'src/cli.ts'),
  platform: 'node',
})

await mkdir(path.join(packageRoot, 'dist'), { recursive: true })
const outputFile = path.join(packageRoot, 'dist/cli.mjs')
await bundle.write({
  file: outputFile,
  format: 'esm',
  banner: '#!/usr/bin/env node',
})
await bundle.close()
await chmod(outputFile, 0o755)
console.log(`Built ${path.relative(repoRoot, outputFile)}`)