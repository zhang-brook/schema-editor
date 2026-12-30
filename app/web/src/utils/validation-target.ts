import type { Schema } from 'schema-editor-core/types/schema'
import type { ValidationIssue } from 'schema-editor-core/core/validation'
import { schemaDirectory, tableDirectory } from 'schema-editor-core/core/workspace/project-documents'
import { COMMON_FILE, INITIAL_DATA_FILE, SCHEMA_FILE, TABLE_FILE } from 'schema-editor-core/core/workspace/layout'

/** Where a validation issue lives in the in-memory project, used by the UI to jump straight to it */
export type ValidationTarget =
  | { kind: 'table'; schemaIdx: number; tableIdx: number; schemaName: string; tableName: string; initialData: boolean }
  | { kind: 'schema'; schemaIdx: number; schemaName: string }
  | { kind: 'common' }

/** Same defensive string read as validateProject, so path generation matches for malformed documents */
function asName(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

/**
 * Resolve a validation issue's project-relative file to the in-memory schema / table it belongs to.
 * Paths are regenerated with the same helpers validateProject uses (sanitizedName-based directories),
 * so `current/schemas/<schema>/<table>/table.json`, `initial-data.json`, `schema.json` and `common.json` all map back.
 * Returns null for files without an editor destination (e.g. `current/database.json`).
 */
export function resolveValidationTarget(issue: Pick<ValidationIssue, 'file'>, schemas: readonly Schema[]): ValidationTarget | null {
  if (issue.file === COMMON_FILE) return { kind: 'common' }
  for (let schemaIdx = 0; schemaIdx < schemas.length; schemaIdx++) {
    const schema = schemas[schemaIdx]
    if (!schema || typeof schema !== 'object') continue
    const schemaName = asName(schema.schema)
    const schemaDir = schemaDirectory(schemaName)
    if (issue.file === `${schemaDir}/${SCHEMA_FILE}`) return { kind: 'schema', schemaIdx, schemaName }
    const tables: readonly unknown[] = Array.isArray(schema.tables) ? schema.tables : []
    for (let tableIdx = 0; tableIdx < tables.length; tableIdx++) {
      const table = tables[tableIdx]
      if (!table || typeof table !== 'object') continue
      const tableName = asName((table as { name?: unknown }).name)
      const tableDir = tableDirectory(schemaName, tableName)
      if (issue.file === `${tableDir}/${TABLE_FILE}` || issue.file === `${tableDir}/${INITIAL_DATA_FILE}`) {
        return {
          kind: 'table',
          schemaIdx,
          tableIdx,
          schemaName,
          tableName,
          initialData: issue.file === `${tableDir}/${INITIAL_DATA_FILE}`,
        }
      }
    }
  }
  return null
}
