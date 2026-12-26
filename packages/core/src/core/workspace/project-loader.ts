import type { CommonConfig, InitialData, Schema, Table } from '../../types/schema'
import { normalizeInitialData } from '../../utils/initial-data-io'
import { COMMON_FILE, INITIAL_DATA_FILE, SCHEMA_FILE, TABLE_FILE } from './layout'
import { applyCommonDefaults } from './normalization'
import { databasePath, schemaDirectory, schemaPrefix, tableDirectory, type ProjectDocuments } from './project-documents'

/** Document-level issue discovered while reading a project (JSON syntax errors, non-object documents) */
export interface ProjectDocumentIssue {
  severity: 'error'
  code: string
  file: string
  pointer: string
  message: string
}

/** Minimal read access needed to load a project; both the browser editors and the Node CLI implement it */
export interface ProjectReader {
  load(paths: readonly string[]): Promise<Map<string, string>>
  listFiles(directory: string): Promise<string[]>
}

export interface ReadProjectResult {
  project: ProjectDocuments
  issues: ProjectDocumentIssue[]
}

export interface ReadProjectOptions {
  /**
   * Tolerant mode (validation): broken documents become issues instead of throwing,
   * and every parsed document is kept raw so structural validation still sees unknown / mistyped properties.
   */
  tolerant?: boolean
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function sortByOrder<T>(items: T[], order: unknown, name: (item: T) => string): void {
  if (!Array.isArray(order)) return
  const positions = new Map<string, number>()
  order.forEach((value, index) => {
    if (typeof value === 'string') positions.set(value, index)
  })
  items.sort((a, b) => (positions.get(name(a)) ?? Infinity) - (positions.get(name(b)) ?? Infinity))
}

/** Parse JSON, turning syntax errors into an issue in tolerant mode and letting them propagate in strict mode */
function parseJson(text: string, file: string, tolerant: boolean, issues: ProjectDocumentIssue[]): unknown {
  try {
    return JSON.parse(text)
  } catch (error) {
    if (!tolerant) throw error
    issues.push({ severity: 'error', code: 'invalid-json', file, pointer: '', message: `Invalid JSON: ${(error as Error).message}` })
    return undefined
  }
}

function nonObjectIssue(file: string, value: unknown): ProjectDocumentIssue {
  return {
    severity: 'error',
    code: 'invalid-type',
    file,
    pointer: '',
    message: `expected object, got ${Array.isArray(value) ? 'array' : typeof value}`,
  }
}

/**
 * Read the current/ project layout into the in-memory project documents.
 *
 * One traversal for every consumer: the editor mounts it in strict mode (`loadWorkspaceDocuments`),
 * the validator / CLI reads it in tolerant mode and reports bad documents as issues instead of aborting.
 */
export async function readProjectDocuments(writer: ProjectReader, options: ReadProjectOptions = {}): Promise<ReadProjectResult> {
  const tolerant = options.tolerant === true
  const issues: ProjectDocumentIssue[] = []
  const root = await writer.load([COMMON_FILE, databasePath])

  // ===== common.json =====
  let common: CommonConfig | null = null
  const commonText = root.get(COMMON_FILE)
  if (commonText === undefined) {
    if (!tolerant) throw new Error(`Missing project document: ${COMMON_FILE}`)
  } else {
    const value = parseJson(commonText, COMMON_FILE, tolerant, issues)
    if (value !== undefined) {
      if (tolerant) {
        // Keep the raw value: validateProject reports a non-object common.json as an invalid-type issue
        common = value as CommonConfig
      } else {
        const defaultConfig = isRecord(value) ? value.default_config : undefined
        if (!isRecord(value) || !isRecord(defaultConfig) || !defaultConfig.mysql || !value.common_used_fields) throw new Error(`Invalid project document: ${COMMON_FILE}`)
        common = value as unknown as CommonConfig
        applyCommonDefaults(common)
      }
    }
  }

  // ===== current/database.json =====
  let schemaOrder: unknown
  const databaseText = root.get(databasePath)
  if (databaseText !== undefined) {
    const value = parseJson(databaseText, databasePath, tolerant, issues)
    if (value !== undefined) {
      if (tolerant) {
        if (isRecord(value)) schemaOrder = value.schema_order
      } else {
        if (!isRecord(value)) throw new Error(`Invalid project document: ${databasePath}`)
        schemaOrder = value.schema_order
      }
    }
  }

  // ===== current/schemas/<schema>/... =====
  const project: ProjectDocuments = { common, schemas: [], initialData: new Map() }
  const allFiles = await writer.listFiles(schemaPrefix.slice(0, -1))
  const schemaFiles = allFiles.filter(path => /^current\/schemas\/[^/]+\/schema\.json$/.test(path))
  const metadataTexts = await writer.load(schemaFiles)
  const initialPaths: { path: string, key: string }[] = []

  for (const schemaFile of schemaFiles) {
    const metadataText = metadataTexts.get(schemaFile)
    if (metadataText === undefined) continue
    const metadataValue = parseJson(metadataText, schemaFile, tolerant, issues)
    if (metadataValue === undefined) continue
    if (!isRecord(metadataValue)) {
      if (!tolerant) throw new Error(`Invalid schema document: ${schemaFile}`)
      issues.push(nonObjectIssue(schemaFile, metadataValue))
      continue
    }

    const schemaName = typeof metadataValue.schema === 'string' ? metadataValue.schema : ''
    let schema: Schema
    if (tolerant) {
      // Keep every raw key of schema.json; the table list is assembled from the table directories below
      schema = { ...metadataValue, tables: [] } as unknown as Schema
    } else {
      if (!schemaName || schemaFile !== `${schemaDirectory(schemaName)}/${SCHEMA_FILE}`) throw new Error(`Invalid schema document: ${schemaFile}`)
      schema = { schema: schemaName, tables: [], pre_sql: metadataValue.pre_sql as Schema['pre_sql'], post_sql: metadataValue.post_sql as Schema['post_sql'] }
    }

    const schemaDirectoryOfFile = schemaFile.slice(0, -`/${SCHEMA_FILE}`.length)
    const tableFiles = allFiles.filter(candidate =>
      candidate.startsWith(`${schemaDirectoryOfFile}/`)
      && candidate.endsWith(`/${TABLE_FILE}`)
      && candidate.slice(schemaDirectoryOfFile.length + 1).split('/').length === 2)
    const tableTexts = await writer.load(tableFiles)

    for (const tableFile of tableFiles) {
      const tableText = tableTexts.get(tableFile)
      if (tableText === undefined) continue
      const tableValue = parseJson(tableText, tableFile, tolerant, issues)
      if (tableValue === undefined) continue
      if (!isRecord(tableValue)) {
        if (!tolerant) throw new Error(`Invalid table document: ${tableFile}`)
        issues.push(nonObjectIssue(tableFile, tableValue))
        continue
      }
      if (!tolerant) {
        const tableName = typeof tableValue.name === 'string' ? tableValue.name : ''
        if (!tableName || tableFile !== `${tableDirectory(schemaName, tableName)}/${TABLE_FILE}`) throw new Error(`Invalid table document: ${tableFile}`)
        tableValue.fields ??= []
        tableValue.indexes ??= []
        if (!Array.isArray(tableValue.fields) || !Array.isArray(tableValue.indexes)) throw new Error(`Invalid table document: ${tableFile}`)
      }
      schema.tables.push(tableValue as unknown as Table)
      const tableName = typeof tableValue.name === 'string' ? tableValue.name : ''
      initialPaths.push({
        path: `${tableFile.slice(0, -`/${TABLE_FILE}`.length)}/${INITIAL_DATA_FILE}`,
        key: `${schemaName}/${tableName}`,
      })
    }
    sortByOrder(schema.tables, metadataValue.table_order, table => (typeof table.name === 'string' ? table.name : ''))
    project.schemas.push(schema)
  }

  // ===== initial data =====
  const initialTexts = await writer.load(initialPaths.map(entry => entry.path))
  for (const entry of initialPaths) {
    const text = initialTexts.get(entry.path)
    if (text === undefined) continue
    const value = parseJson(text, entry.path, tolerant, issues)
    if (value === undefined) continue
    if (tolerant) {
      // Raw value: structural validation reports malformed initial-data documents with their schema
      project.initialData.set(entry.key, value as InitialData)
    } else {
      const initial = normalizeInitialData(value)
      if (!initial) throw new Error(`Invalid initial data document: ${entry.path}`)
      project.initialData.set(entry.key, initial)
    }
  }

  sortByOrder(project.schemas, schemaOrder, schema => (typeof schema.schema === 'string' ? schema.schema : ''))
  if (!tolerant && common) common.schema_order = project.schemas.map(schema => schema.schema)
  return { project, issues }
}