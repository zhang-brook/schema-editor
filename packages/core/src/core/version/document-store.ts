/**
 * In-memory version / migration / environment document store.
 *
 * The editor stages every document change through a file buffer (`FileChange[]`) so version artifacts follow
 * the same save/undo rules as the rest of the project. Decoders validate only the shapes required by lists,
 * diff and DDL generation, without rewriting malformed raw documents.
 */
import type { FileChange } from '../workspace/save-coordinator'
import { VERSIONS_DIR } from '../workspace/layout'
import { jsonContent } from '../workspace/project-documents'
import type { Environment, Migration, VersionSnapshot, VersionSummary } from './types'

export interface VersionDocumentStore {
  readonly files: ReadonlyMap<string, string>
  update(changes: readonly FileChange[]): void
}

export type DocumentDecoder<T> = (value: unknown) => T | null

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isString = (value: unknown): value is string => typeof value === 'string'
const isStringArray = (value: unknown): value is string[] => Array.isArray(value) && value.every(isString)
const hasMetadata = (value: unknown): value is Record<string, unknown> =>
  isRecord(value) && isString(value.id) && value.id.length > 0
  && isString(value.name) && isString(value.created_at) && value.created_at.length > 0

export const decodeVersion: DocumentDecoder<VersionSnapshot> = value => {
  if (!hasMetadata(value) || !isString(value.struct_version)
    || (value.parent_id !== undefined && !isString(value.parent_id))
    || !isStringArray(value.schema_order) || !isRecord(value.initial_data)
    || (value.common !== null && !isRecord(value.common))
    || !Array.isArray(value.schemas)) return null
  for (const schema of value.schemas) {
    if (!isRecord(schema) || !isString(schema.schema) || !Array.isArray(schema.tables)) return null
    for (const table of schema.tables) {
      if (!isRecord(table) || !isString(table.name)
        || !Array.isArray(table.fields) || !Array.isArray(table.indexes)
        || !table.fields.every(field => isRecord(field) && isString(field.field_name))
        || !table.indexes.every(index => isRecord(index) && isString(index.type)
          && Array.isArray(index.columns) && index.columns.every(column => isRecord(column) && isString(column.name)))) return null
    }
  }
  return value as unknown as VersionSnapshot
}

export const decodeMigration: DocumentDecoder<Migration> = value => {
  if (!hasMetadata(value) || !isString(value.from_version) || !isString(value.to_version)
    || !isString(value.updated_at) || !Array.isArray(value.steps)
    || (value.note !== undefined && !isString(value.note))) return null
  // Older migrations did not contain renames. Normalize in memory only.
  const renames = value.renames ?? []
  if (!Array.isArray(renames) || !renames.every(rename => isRecord(rename)
    && ['schema', 'table', 'field', 'index'].includes(String(rename.kind))
    && isString(rename.from) && isString(rename.to)
    && ['editor', 'auto', 'manual'].includes(String(rename.source)))) return null
  for (const step of value.steps) {
    if (!isRecord(step)) return null
    switch (step.type) {
      case 'auto_diff':
        if (step.only_tables !== undefined && !isStringArray(step.only_tables)) return null
        break
      case 'clear_column':
        if (![step.schema, step.table, step.column].every(isString)) return null
        break
      case 'sql_transform':
      case 'custom_sql':
        if (![step.mysql, step.postgresql, step.sqlite].every(sql => sql === undefined || isString(sql))) return null
        break
      default:
        return null
    }
  }
  if (value.env_status !== undefined && (!isRecord(value.env_status)
    || !Object.values(value.env_status).every(status => isRecord(status) && typeof status.executed === 'boolean'
      && (status.executed_at === undefined || isString(status.executed_at))
      && (status.note === undefined || isString(status.note))))) return null
  return { ...value, renames } as unknown as Migration
}

export const decodeEnvironment: DocumentDecoder<Environment> = value => {
  if (!hasMetadata(value) || !isString(value.version_id) || !isString(value.updated_at)
    || (value.note !== undefined && !isString(value.note))) return null
  return value as unknown as Environment
}

export function documentPath(directory: string, id: string): string | null {
  return id && !/[/\\]/.test(id) && id !== '.' && id !== '..' ? `${directory}/${id}.json` : null
}

export function readDocument<T extends { id: string }>(
  documents: VersionDocumentStore,
  directory: string,
  id: string,
  decode: DocumentDecoder<T>,
): T | null {
  const path = documentPath(directory, id)
  const content = path ? documents.files.get(path) : undefined
  if (content === undefined) return null
  try {
    const value = decode(JSON.parse(content))
    return value?.id === id ? value : null
  } catch {
    return null
  }
}

export function listDocuments<T extends { id: string; created_at: string }>(
  documents: VersionDocumentStore,
  directory: string,
  decode: DocumentDecoder<T>,
): T[] {
  const result: T[] = []
  const prefix = `${directory}/`
  for (const path of documents.files.keys()) {
    if (!path.startsWith(prefix) || !path.endsWith('.json')) continue
    const id = path.slice(prefix.length, -5)
    if (documentPath(directory, id) !== path) continue
    const value = readDocument(documents, directory, id, decode)
    if (value) result.push(value)
  }
  return result.sort((a, b) => a.created_at.localeCompare(b.created_at))
}

export function stageDocument<T extends { id: string }>(
  documents: VersionDocumentStore,
  directory: string,
  value: T,
  decode: DocumentDecoder<T>,
  create = false,
): T {
  const path = documentPath(directory, value.id)
  if (!path) throw new Error('Invalid document id')
  if (documents.files.has(path) && (create || !readDocument(documents, directory, value.id, decode))) {
    throw new Error(`Cannot overwrite existing document: ${path}`)
  }
  const content = jsonContent(value)
  const stored = decode(JSON.parse(content))
  if (!stored) throw new Error(`Invalid document: ${path}`)
  documents.update([{ path, content }])
  return stored
}

export function removeDocument(documents: VersionDocumentStore, directory: string, id: string): void {
  const path = documentPath(directory, id)
  if (path && documents.files.has(path)) documents.update([{ path, content: null }])
}

export function versionSummary(snapshot: VersionSnapshot): VersionSummary {
  const { id, name, created_at, parent_id } = snapshot
  return { id, name, created_at, ...(parent_id ? { parent_id } : {}) }
}

export function listVersionSummaries(documents: VersionDocumentStore): VersionSummary[] {
  return listDocuments(documents, VERSIONS_DIR, decodeVersion).map(versionSummary)
}