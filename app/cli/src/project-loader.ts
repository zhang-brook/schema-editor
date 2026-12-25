import { validateProject, type ValidationIssue } from '../../../packages/core/src/core/validation/index'
import { COMMON_FILE, INITIAL_DATA_FILE, SCHEMA_FILE, TABLE_FILE } from '../../../packages/core/src/core/workspace/layout'
import { databasePath, type ProjectDocuments } from '../../../packages/core/src/core/workspace/project-documents'
import type { CommonConfig, InitialData, Schema } from '../../../packages/core/src/types/schema'
import { NodeProjectReader } from './node-reader'

/** Result of reading a project directory for validation: the assembled in-memory project plus every issue found */
export interface LoadedProject {
  project: ProjectDocuments
  issues: ValidationIssue[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Parse one document, turning JSON syntax errors into a validation issue instead of aborting the whole run */
function parseDocument(text: string, file: string, issues: ValidationIssue[]): unknown {
  try {
    return JSON.parse(text)
  } catch (error) {
    issues.push({
      severity: 'error',
      code: 'invalid-json',
      file,
      pointer: '',
      message: `Invalid JSON: ${(error as Error).message}`,
    })
    return undefined
  }
}

/** Order items by an explicit name order; names missing from the order keep their relative position at the end */
function sortByOrder<T>(items: T[], order: unknown, nameOf: (item: T) => string): T[] {
  if (!Array.isArray(order)) return items
  const positions = new Map<string, number>()
  order.forEach((value, index) => {
    if (typeof value === 'string') positions.set(value, index)
  })
  return [...items].sort((a, b) => (positions.get(nameOf(a)) ?? Infinity) - (positions.get(nameOf(b)) ?? Infinity))
}

/**
 * Read a project directory tolerantly for `validate`:
 * every JSON document is parsed as-is (unknown keys stay visible), broken files become issues,
 * and the assembled project is checked with the core `validateProject` (structure + semantics).
 */
export async function loadProjectForValidation(root: string): Promise<LoadedProject> {
  const reader = new NodeProjectReader(root)
  const issues: ValidationIssue[] = []
  const project: ProjectDocuments = { common: null, schemas: [], initialData: new Map() }

  // ===== common.json =====
  const commonText = await reader.readText(COMMON_FILE)
  if (commonText !== undefined) {
    const parsed = parseDocument(commonText, COMMON_FILE, issues)
    // Keep the raw value: validateProject reports a non-object common.json as an invalid-type issue
    if (parsed !== undefined) project.common = parsed as CommonConfig
  }

  // ===== current/database.json =====
  let schemaOrder: unknown
  const databaseText = await reader.readText(databasePath)
  if (databaseText !== undefined) {
    const database = parseDocument(databaseText, databasePath, issues)
    if (isRecord(database)) schemaOrder = database.schema_order
  }

  // ===== current/schemas/<schema>/... =====
  const schemaFiles = (await reader.listFiles('current/schemas')).filter(relativePath => /^current\/schemas\/[^/]+\/schema\.json$/.test(relativePath))
  for (const schemaFile of schemaFiles) {
    const schemaDirectory = schemaFile.slice(0, -`/${SCHEMA_FILE}`.length)
    const metadataText = await reader.readText(schemaFile)
    if (metadataText === undefined) continue
    const metadata = parseDocument(metadataText, schemaFile, issues)
    if (metadata === undefined) continue
    if (!isRecord(metadata)) {
      issues.push({ severity: 'error', code: 'invalid-type', file: schemaFile, pointer: '', message: `expected object, got ${Array.isArray(metadata) ? 'array' : typeof metadata}` })
      continue
    }
    // Keep every raw key of schema.json; the table list is assembled from the table directories below
    const schema: Record<string, unknown> = { ...metadata, tables: [] }
    const schemaName = typeof metadata.schema === 'string' ? metadata.schema : ''
    const tableFiles = (await reader.listFiles(schemaDirectory)).filter(relativePath => relativePath.startsWith(`${schemaDirectory}/`) && relativePath.endsWith(`/${TABLE_FILE}`) && relativePath.slice(schemaDirectory.length + 1).split('/').length === 2)

    for (const tableFile of tableFiles) {
      const tableDirectory = tableFile.slice(0, -`/${TABLE_FILE}`.length)
      const tableText = await reader.readText(tableFile)
      if (tableText === undefined) continue
      const table = parseDocument(tableText, tableFile, issues)
      if (table === undefined) continue
      if (!isRecord(table)) {
        issues.push({ severity: 'error', code: 'invalid-type', file: tableFile, pointer: '', message: `expected object, got ${Array.isArray(table) ? 'array' : typeof table}` })
        continue
      }
      ;(schema.tables as unknown[]).push(table)

      const initialFile = `${tableDirectory}/${INITIAL_DATA_FILE}`
      const initialText = await reader.readText(initialFile)
      if (initialText === undefined) continue
      const initial = parseDocument(initialText, initialFile, issues)
      if (initial === undefined) continue
      // Initial data is always keyed by the raw names so semantic checks line up with validateProject's lookup
      const tableName = typeof table.name === 'string' ? table.name : ''
      project.initialData.set(`${schemaName}/${tableName}`, initial as InitialData)
    }

    project.schemas.push(schema as unknown as Schema)
  }

  project.schemas = sortByOrder(project.schemas, schemaOrder, schema => (typeof schema?.schema === 'string' ? schema.schema : ''))

  issues.push(...validateProject(project))
  return { project, issues }
}