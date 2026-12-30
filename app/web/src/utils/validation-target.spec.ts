import { describe, expect, it } from 'vitest'
import type { Schema } from 'schema-editor-core/types/schema'
import { schemaDirectory, tableDirectory } from 'schema-editor-core/core/workspace/project-documents'
import { INITIAL_DATA_FILE, SCHEMA_FILE, TABLE_FILE } from 'schema-editor-core/core/workspace/layout'
import { resolveValidationTarget } from './validation-target'

function project(): Schema[] {
  return [
    { schema: 'app', tables: [] },
    {
      schema: 'biz_spidermemos',
      tables: [
        { name: 'main_space_info', comment: '', fields: [], indexes: [] },
        { name: 'gtd_todo_info', comment: '', fields: [], indexes: [] },
      ],
    },
  ]
}

describe('resolveValidationTarget', () => {
  it('maps table.json and initial-data.json paths to the owning table', () => {
    const schemas = project()
    const tableFile = `${tableDirectory('biz_spidermemos', 'gtd_todo_info')}/${TABLE_FILE}`
    expect(resolveValidationTarget({ file: tableFile }, schemas)).toEqual({
      kind: 'table',
      schemaIdx: 1,
      tableIdx: 1,
      schemaName: 'biz_spidermemos',
      tableName: 'gtd_todo_info',
      initialData: false,
    })
    const initialFiles = `${tableDirectory('biz_spidermemos', 'main_space_info')}/${INITIAL_DATA_FILE}`
    expect(resolveValidationTarget({ file: initialFiles }, schemas)).toEqual({
      kind: 'table',
      schemaIdx: 1,
      tableIdx: 0,
      schemaName: 'biz_spidermemos',
      tableName: 'main_space_info',
      initialData: true,
    })
  })

  it('maps schema.json paths to the owning schema', () => {
    const file = `${schemaDirectory('app')}/${SCHEMA_FILE}`
    expect(resolveValidationTarget({ file }, project())).toEqual({ kind: 'schema', schemaIdx: 0, schemaName: 'app' })
  })

  it('maps common.json to the common config destination', () => {
    expect(resolveValidationTarget({ file: 'common.json' }, project())).toEqual({ kind: 'common' })
  })

  it('returns null for documents without an editor destination', () => {
    const schemas = project()
    expect(resolveValidationTarget({ file: 'current/database.json' }, schemas)).toBeNull()
    expect(resolveValidationTarget({ file: 'current/schemas/app/tables/missing/table.json' }, schemas)).toBeNull()
  })

  it('uses sanitized directory names so names with illegal path characters still resolve', () => {
    const schemas: Schema[] = [
      { schema: 'a/b', tables: [{ name: 't:1', comment: '', fields: [], indexes: [] }] },
    ]
    const file = `${tableDirectory('a/b', 't:1')}/${TABLE_FILE}`
    expect(file).toBe('current/schemas/a_b/t_1/table.json')
    expect(resolveValidationTarget({ file }, schemas)).toEqual({
      kind: 'table',
      schemaIdx: 0,
      tableIdx: 0,
      schemaName: 'a/b',
      tableName: 't:1',
      initialData: false,
    })
  })
})
