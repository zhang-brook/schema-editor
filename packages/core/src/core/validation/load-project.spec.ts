import { describe, expect, it } from 'vitest'
import { COMMON_FILE } from '../workspace/layout'
import { createDefaultCommonConfig } from '../workspace/workspace-session'
import { databasePath, jsonContent, tableDirectory } from '../workspace/project-documents'
import { loadProjectForValidation } from './load-project'
import type { ProjectReader } from '../workspace/project-loader'

class MemoryReader implements ProjectReader {
  constructor(readonly files: Map<string, string>) {}

  async load(paths: readonly string[]): Promise<Map<string, string>> {
    const result = new Map<string, string>()
    for (const path of paths) {
      const content = this.files.get(path)
      if (content !== undefined) result.set(path, content)
    }
    return result
  }

  async listFiles(directory: string): Promise<string[]> {
    return [...this.files.keys()].filter(path => path.startsWith(`${directory}/`)).sort()
  }
}

function fixture() {
  const common = createDefaultCommonConfig()
  delete common.unified_types
  const files = new Map<string, string>([
    [COMMON_FILE, jsonContent(common)],
    [databasePath, jsonContent({ schema_order: ['app'] })],
    ['current/schemas/app/schema.json', jsonContent({ schema: 'app', table_order: ['users'] })],
    [`${tableDirectory('app', 'users')}/table.json`, jsonContent({
      name: 'users',
      comment: '',
      fields: [{ field_name: 'id', unified_type: 'BigInt' }],
      indexes: [],
    })],
  ])
  return { files, reader: new MemoryReader(files) }
}

describe('loadProjectForValidation', () => {
  it('loads and validates a project through the shared tolerant loader', async () => {
    const { reader } = fixture()
    const { project, issues } = await loadProjectForValidation(reader)
    expect(issues).toEqual([])
    expect(project.schemas.map(schema => schema.schema)).toEqual(['app'])
  })

  it('turns broken JSON into an invalid-json issue and keeps raw documents for structural validation', async () => {
    const { files, reader } = fixture()
    const tablePath = `${tableDirectory('app', 'users')}/table.json`
    files.set(tablePath, jsonContent({ name: 'users', comment: '', fields: [], indexes: [], unexpected_key: true }))
    files.set(`${tableDirectory('app', 'users')}/initial-data.json`, '{ not json')
    const { project, issues } = await loadProjectForValidation(reader)
    expect(project.common).toMatchObject(createDefaultCommonConfig())
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ severity: 'error', code: 'unknown-property', file: tablePath, pointer: '/unexpected_key' }),
      expect.objectContaining({ severity: 'error', code: 'invalid-json', file: `${tableDirectory('app', 'users')}/initial-data.json` }),
    ]))
  })
})