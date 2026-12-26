import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createDefaultCommonConfig } from '../../../packages/core/src/core/workspace/workspace-session'
import type { Table } from '../../../packages/core/src/types/schema'
import { runCli } from './cli'

const tempDirs: string[] = []
let projectDir = ''

async function writeJson(relativePath: string, value: unknown) {
  const target = path.join(projectDir, ...relativePath.split('/'))
  await mkdir(path.dirname(target), { recursive: true })
  await writeFile(target, JSON.stringify(value, null, 2), 'utf8')
}

function usersTable(): Table {
  return {
    name: 'users',
    comment: 'Users',
    fields: [
      { field_name: 'id', field_type: 'int' },
      { field_name: 'email', field_type: 'varchar', field_length: 255 },
    ],
    indexes: [{ type: 'unique', columns: [{ name: 'email' }] }],
  }
}

async function createProject() {
  await writeJson('common.json', createDefaultCommonConfig())
  await writeJson('current/database.json', { schema_order: ['app'] })
  await writeJson('current/schemas/app/schema.json', { schema: 'app', table_order: ['users'] })
  await writeJson('current/schemas/app/users/table.json', usersTable())
  await writeJson('current/schemas/app/users/initial-data.json', { rows: [{ data: { id: 1, email: 'a@b.com' } }] })
}

function capture() {
  const out: string[] = []
  const err: string[] = []
  return {
    out, err,
    io: { stdout: (text: string) => out.push(text), stderr: (text: string) => err.push(text), cwd: projectDir },
    stdout: () => out.join('\n'),
    stderr: () => err.join('\n'),
  }
}

beforeEach(async () => {
  projectDir = await mkdtemp(path.join(tmpdir(), 'schema-editor-cli-'))
  tempDirs.push(projectDir)
})

afterEach(async () => {
  await rm(tempDirs.pop()!, { recursive: true, force: true })
})

describe('schema-editor validate', () => {
  it('accepts a valid project', async () => {
    await createProject()
    const c = capture()
    expect(await runCli(['validate'], c.io)).toBe(0)
    expect(c.stdout()).toBe('No issues found.')
    expect(c.stderr()).toBe('')
  })

  it('accepts projects whose common.json relies on the built-in default unified types', async () => {
    await createProject()
    const common = createDefaultCommonConfig()
    delete common.unified_types
    await writeJson('common.json', common)
    const table = usersTable()
    table.fields = [
      { field_name: 'id', unified_type: 'BigInt' },
      { field_name: 'email', unified_type: 'String' },
    ]
    await writeJson('current/schemas/app/users/table.json', table)
    const c = capture()
    expect(await runCli(['validate'], c.io)).toBe(0)
    expect(c.stdout()).toBe('No issues found.')
    expect(c.stderr()).toBe('')
  })

  it('reports structural and semantic issues with file + JSON Pointer locations', async () => {
    await createProject()
    const table = { ...usersTable(), unexpected_key: true, indexes: [{ type: 'index', columns: [{ name: 'nope' }] }] }
    await writeJson('current/schemas/app/users/table.json', table)
    const c = capture()
    expect(await runCli(['validate', projectDir], c.io)).toBe(1)
    const output = c.stderr()
    expect(output).toContain('current/schemas/app/users/table.json#/unexpected_key: error [unknown-property]')
    expect(output).toContain('current/schemas/app/users/table.json#/indexes/0/columns/0/name: error [index-column-missing]')
    expect(output).toContain('2 error(s), 0 warning(s)')
  })

  it('prints a machine-readable report with --json', async () => {
    await createProject()
    await writeJson('common.json', { ...createDefaultCommonConfig(), generate_ai_guide: true })
    const c = capture()
    expect(await runCli(['validate', '--json'], c.io)).toBe(1)
    const report = JSON.parse(c.stdout())
    expect(report.ok).toBe(false)
    expect(report.errors).toBe(1)
    expect(report.issues).toEqual([
      expect.objectContaining({ severity: 'error', code: 'unknown-property', file: 'common.json', pointer: '/generate_ai_guide' }),
    ])
  })

  it('fails on warnings only when --strict is set', async () => {
    await createProject()
    await writeJson('current/schemas/app/users/initial-data.json', { rows: [{ data: { id: 1, legacy_col: 'x' } }] })
    const relaxed = capture()
    expect(await runCli(['validate'], relaxed.io)).toBe(0)
    expect(relaxed.stdout()).toContain('0 error(s), 1 warning(s)')
    const strict = capture()
    expect(await runCli(['validate', '--strict'], strict.io)).toBe(1)
  })

  it('turns broken JSON into an invalid-json issue instead of crashing', async () => {
    await createProject()
    await writeFile(path.join(projectDir, 'current/schemas/app/users/table.json'), '{ not json', 'utf8')
    const c = capture()
    expect(await runCli(['validate'], c.io)).toBe(1)
    expect(c.stderr()).toContain('current/schemas/app/users/table.json: error [invalid-json]')
  })

  it('reports a missing project directory as a missing common.json', async () => {
    const c = capture()
    expect(await runCli(['validate', path.join(projectDir, 'does-not-exist')], c.io)).toBe(1)
    expect(c.stderr()).toContain('common.json: error [missing-document]')
  })
})

describe('schema-editor generate', () => {
  it('writes the same SQL outputs as the editor under output/', async () => {
    await createProject()
    const c = capture()
    expect(await runCli(['generate'], c.io)).toBe(0)
    const mysql = await readFile(path.join(projectDir, 'output/mysql/app.sql'), 'utf8')
    expect(mysql).toContain('CREATE TABLE')
    expect(mysql).toContain('`users`')
    expect(existsSync(path.join(projectDir, 'output/postgresql/app.sql'))).toBe(true)
    expect(existsSync(path.join(projectDir, 'output/sqlite/app.sql'))).toBe(true)
    expect(existsSync(path.join(projectDir, 'output/mysql/__initial_data__.sql'))).toBe(true)
    expect(c.stdout()).toContain('mysql/app.sql')
  })

  it('writes to a custom directory with --out', async () => {
    await createProject()
    const outDir = await mkdtemp(path.join(tmpdir(), 'schema-editor-out-'))
    tempDirs.push(outDir)
    const c = capture()
    expect(await runCli(['generate', '--out', outDir], c.io)).toBe(0)
    expect(existsSync(path.join(outDir, 'mysql/app.sql'))).toBe(true)
    expect(existsSync(path.join(projectDir, 'output'))).toBe(false)
  })

  it('refuses to generate when the project has validation errors', async () => {
    await createProject()
    await writeJson('current/schemas/app/users/table.json', { ...usersTable(), indexes: [{ type: 'index', columns: [{ name: 'nope' }] }] })
    const c = capture()
    expect(await runCli(['generate'], c.io)).toBe(1)
    expect(c.stderr()).toContain('index-column-missing')
    expect(c.stderr()).toContain('fix them before generating SQL')
    expect(existsSync(path.join(projectDir, 'output'))).toBe(false)
  })
})

describe('schema-editor schema / help', () => {
  it('lists available schemas and prints one as JSON', async () => {
    const c = capture()
    expect(await runCli(['schema'], c.io)).toBe(0)
    expect(c.stdout()).toContain('table:')
    const one = capture()
    expect(await runCli(['schema', 'table'], one.io)).toBe(0)
    const schema = JSON.parse(one.stdout())
    expect(schema.$schema).toBe('https://json-schema.org/draft/2020-12/schema')
    expect(schema.properties.fields).toBeDefined()
  })

  it('rejects unknown schema names, commands and options', async () => {
    const unknownSchema = capture()
    expect(await runCli(['schema', 'nope'], unknownSchema.io)).toBe(1)
    expect(unknownSchema.stderr()).toContain('Unknown schema "nope"')

    const unknownCommand = capture()
    expect(await runCli(['frobnicate'], unknownCommand.io)).toBe(1)
    expect(unknownCommand.stderr()).toContain('Unknown command: frobnicate')

    const unknownOption = capture()
    expect(await runCli(['validate', '--wat'], unknownOption.io)).toBe(1)
    expect(unknownOption.stderr()).toContain('Unknown option: --wat')
  })

  it('prints help and version', async () => {
    const help = capture()
    expect(await runCli(['--help'], help.io)).toBe(0)
    expect(help.stdout()).toContain('schema-editor validate')
    const version = capture()
    expect(await runCli(['--version'], version.io)).toBe(0)
    expect(version.stdout()).toMatch(/^\d+\.\d+\.\d+/)
  })
})