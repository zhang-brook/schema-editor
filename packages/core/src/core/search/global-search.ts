import type { CommonConfig, Field, Schema, Table } from '../../types/schema'
import { resolveField } from '../../utils/sql-generator/shared'
import { formatCommentText } from '../../utils/table-comment-utils'

export type GlobalSearchKind = 'schema' | 'table' | 'field' | 'index' | 'commonField' | 'unifiedType'

/** Which part of a search hit the query matched best */
export type GlobalSearchMatchField = 'name' | 'comment' | 'detail' | 'extra'

interface GlobalSearchHitBase {
  id: string
  kind: GlobalSearchKind
  /** Primary display text */
  name: string
  /** Parent breadcrumb such as schema or schema.table (empty for project-level entries) */
  path: string
  /** Comment shown as the secondary line */
  comment?: string
  /** Extra detail shown next to the comment (field type, index columns, type description) */
  detail?: string
  matchedField: GlobalSearchMatchField
  score: number
}

export interface SchemaSearchHit extends GlobalSearchHitBase {
  kind: 'schema'
  schemaIdx: number
  schemaName: string
}

export interface TableSearchHit extends GlobalSearchHitBase {
  kind: 'table'
  schemaIdx: number
  tableIdx: number
  schemaName: string
  tableName: string
}

export interface FieldSearchHit extends GlobalSearchHitBase {
  kind: 'field'
  schemaIdx: number
  tableIdx: number
  fieldIdx: number
  schemaName: string
  tableName: string
  fieldName: string
}

export interface IndexSearchHit extends GlobalSearchHitBase {
  kind: 'index'
  schemaIdx: number
  tableIdx: number
  indexIdx: number
  schemaName: string
  tableName: string
  /** Core index name with {pre}/{post} placeholders stripped; empty for auto-named indexes */
  indexName: string
}

export interface CommonFieldSearchHit extends GlobalSearchHitBase {
  kind: 'commonField'
  fieldName: string
}

export interface UnifiedTypeSearchHit extends GlobalSearchHitBase {
  kind: 'unifiedType'
  typeName: string
}

export type GlobalSearchHit =
  | SchemaSearchHit
  | TableSearchHit
  | FieldSearchHit
  | IndexSearchHit
  | CommonFieldSearchHit
  | UnifiedTypeSearchHit

export interface GlobalSearchSource {
  common?: CommonConfig | null
  schemas: readonly Schema[]
}

export interface GlobalSearchOptions {
  /** Maximum number of hits returned (defaults to DEFAULT_GLOBAL_SEARCH_LIMIT) */
  limit?: number
}

export interface GlobalSearchResponse {
  hits: GlobalSearchHit[]
  /** Total matches before applying the limit */
  total: number
}

export const DEFAULT_GLOBAL_SEARCH_LIMIT = 200

const KIND_ORDER: Record<GlobalSearchKind, number> = {
  schema: 0,
  table: 1,
  field: 2,
  index: 3,
  commonField: 4,
  unifiedType: 5,
}

interface SearchableText {
  field: GlobalSearchMatchField
  text: string
}

interface EvaluatedCandidate {
  score: number
  matchedField: GlobalSearchMatchField
}


/** Split a search query into lower-cased terms; multiple terms must all match (AND semantics) */
export function tokenizeSearchQuery(query: string): string[] {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return [...new Set(tokens)]
}

function evaluateCandidate(texts: readonly SearchableText[], tokens: readonly string[]): EvaluatedCandidate | null {
  const entries = texts
    .filter(entry => entry.text)
    .map(entry => ({ field: entry.field, text: entry.text.toLowerCase() }))
  if (!entries.length) return null

  const combined = entries.map(entry => entry.text).join('\n')
  for (const token of tokens) {
    if (!combined.includes(token)) return null
  }

  const nameText = entries.find(entry => entry.field === 'name')?.text ?? ''
  const fullQuery = tokens.join(' ')
  const fieldHasAllTokens = (field: GlobalSearchMatchField) => {
    const joined = entries.filter(entry => entry.field === field).map(entry => entry.text).join(' ')
    return tokens.every(token => joined.includes(token))
  }

  let score = 30
  let matchedField: GlobalSearchMatchField = 'extra'

  if (nameText && nameText === fullQuery) {
    matchedField = 'name'
    score = 100
  } else if (nameText && fieldHasAllTokens('name')) {
    matchedField = 'name'
    score = nameText.startsWith(tokens[0]!) ? 85 : 70
  } else if (fieldHasAllTokens('comment')) {
    matchedField = 'comment'
    score = 55
  } else if (fieldHasAllTokens('detail')) {
    matchedField = 'detail'
    score = 45
  } else if (nameText && tokens.some(token => nameText.includes(token))) {
    matchedField = 'name'
    score = 50
  } else if (entries.some(entry => entry.field === 'comment' && tokens.some(token => entry.text.includes(token)))) {
    matchedField = 'comment'
    score = 40
  } else if (entries.some(entry => entry.field === 'detail' && tokens.some(token => entry.text.includes(token)))) {
    matchedField = 'detail'
    score = 35
  }

  return { score, matchedField }
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value : value == null ? '' : String(value)
}

function commentBeforeText(value: unknown): string {
  if (typeof value === 'string' || Array.isArray(value)) {
    return formatCommentText(value as string | (string | null)[] | undefined)
  }
  return ''
}

function fieldTypeText(field: Field, resolved: Field): string {
  const type = resolved.unified_type || resolved.field_type || field.field_type || ''
  return asText(type)
}

function fieldExtraText(field: Field, resolved: Field, table: Table): string {
  const parts: string[] = []
  const before = table.comment_before_fields?.[field.field_name]
  if (before !== undefined) parts.push(commentBeforeText(before))
  for (const option of field.comment_options ?? resolved.comment_options ?? []) {
    if (option && typeof option === 'object') parts.push(asText(option.label))
  }
  for (const override of [field.mysql, field.postgresql, field.sqlite]) {
    if (override?.field_type) parts.push(asText(override.field_type))
  }
  return parts.filter(Boolean).join('\n')
}

function indexCoreName(name: unknown): string {
  return asText(name).replace('{pre}', '').replace('{post}', '')
}

function indexColumnsText(index: Table['indexes'][number]): string {
  if (!Array.isArray(index.columns)) return ''
  return index.columns
    .map(column => {
      if (!column || typeof column !== 'object') return ''
      const direction = column.sort_order === 'DESC' ? ' DESC' : ''
      return `${asText(column.name)}${direction}`.trim()
    })
    .filter(Boolean)
    .join(', ')
}

function indexExtraText(index: Table['indexes'][number]): string {
  const parts: string[] = []
  if (index.using) parts.push(asText(index.using))
  if (index.pre_comment) parts.push(asText(index.pre_comment))
  for (const override of [index.mysql, index.postgresql, index.sqlite]) {
    if (!override || typeof override !== 'object') continue
    if (override.name) parts.push(indexCoreName(override.name))
    if ('where' in override && override.where) parts.push(asText(override.where))
  }
  return parts.filter(Boolean).join('\n')
}

function compareHits(a: GlobalSearchHit, b: GlobalSearchHit, order: Map<string, number>): number {
  if (b.score !== a.score) return b.score - a.score
  if (a.kind !== b.kind) return KIND_ORDER[a.kind] - KIND_ORDER[b.kind]
  return (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0)
}

/**
 * Search schemas, tables, fields, indexes and project-level config (common fields / unified types).
 * Matching is case-insensitive substring matching; whitespace-separated terms are combined with AND.
 * Results are ranked by match quality (exact name > name prefix > name substring > comment > detail > extra).
 */
export function searchProject(
  source: GlobalSearchSource,
  query: string,
  options: GlobalSearchOptions = {},
): GlobalSearchResponse {
  const tokens = tokenizeSearchQuery(query)
  if (!tokens.length) return { hits: [], total: 0 }

  const limit = options.limit ?? DEFAULT_GLOBAL_SEARCH_LIMIT
  const hits: GlobalSearchHit[] = []
  const order = new Map<string, number>()
  const common = source.common ?? null
  const schemas = Array.isArray(source.schemas) ? source.schemas : []

  const push = (hit: GlobalSearchHit, texts: readonly SearchableText[]) => {
    const evaluated = evaluateCandidate(texts, tokens)
    if (!evaluated) return
    order.set(hit.id, order.size)
    hits.push({ ...hit, score: evaluated.score, matchedField: evaluated.matchedField })
  }

  const visitTable = (schema: Schema, schemaIdx: number, schemaName: string, table: Table, tableIdx: number) => {
    const tableName = asText(table.name)
    const tablePath = schemaName ? `${schemaName}.${tableName}` : tableName
    const tableComment = asText(table.comment)
    const tableBefore = commentBeforeText(table.comment_before_table)

    push(
      {
        id: `table:${schemaIdx}:${tableIdx}`,
        kind: 'table',
        name: tableName,
        path: schemaName,
        comment: tableComment || undefined,
        schemaIdx,
        tableIdx,
        schemaName,
        tableName,
        matchedField: 'name',
        score: 0,
      },
      [
        { field: 'name', text: tableName },
        { field: 'comment', text: tableComment },
        { field: 'extra', text: tableBefore },
      ],
    )

    const fields: readonly Field[] = Array.isArray(table.fields) ? table.fields : []
    for (let fieldIdx = 0; fieldIdx < fields.length; fieldIdx++) {
      const field = fields[fieldIdx]
      if (!field || typeof field !== 'object') continue
      const fieldName = asText(field.field_name)
      const resolved = resolveField(field, common)
      const comment = asText(resolved.comment)
      const detail = fieldTypeText(field, resolved)
      push(
        {
          id: `field:${schemaIdx}:${tableIdx}:${fieldIdx}`,
          kind: 'field',
          name: fieldName,
          path: tablePath,
          comment: comment || undefined,
          detail: detail || undefined,
          schemaIdx,
          tableIdx,
          fieldIdx,
          schemaName,
          tableName,
          fieldName,
          matchedField: 'name',
          score: 0,
        },
        [
          { field: 'name', text: fieldName },
          { field: 'comment', text: comment },
          { field: 'detail', text: detail },
          { field: 'extra', text: fieldExtraText(field, resolved, table) },
        ],
      )
    }

    const indexes: readonly Table['indexes'][number][] = Array.isArray(table.indexes) ? table.indexes : []
    for (let indexIdx = 0; indexIdx < indexes.length; indexIdx++) {
      const index = indexes[indexIdx]
      if (!index || typeof index !== 'object') continue
      const coreName = indexCoreName(index.name)
      const columns = indexColumnsText(index)
      const comment = asText(index.comment)
      push(
        {
          id: `index:${schemaIdx}:${tableIdx}:${indexIdx}`,
          kind: 'index',
          name: coreName,
          path: tablePath,
          comment: comment || undefined,
          detail: columns || undefined,
          schemaIdx,
          tableIdx,
          indexIdx,
          schemaName,
          tableName,
          indexName: coreName,
          matchedField: 'name',
          score: 0,
        },
        [
          { field: 'name', text: coreName },
          { field: 'comment', text: comment },
          { field: 'detail', text: columns },
          { field: 'extra', text: indexExtraText(index) },
        ],
      )
    }
  }

  for (let schemaIdx = 0; schemaIdx < schemas.length; schemaIdx++) {
    const schema = schemas[schemaIdx]
    if (!schema || typeof schema !== 'object') continue
    const schemaName = asText(schema.schema)
    push(
      {
        id: `schema:${schemaIdx}`,
        kind: 'schema',
        name: schemaName,
        path: '',
        schemaIdx,
        schemaName,
        matchedField: 'name',
        score: 0,
      },
      [{ field: 'name', text: schemaName }],
    )

    const tables: readonly Table[] = Array.isArray(schema.tables) ? schema.tables : []
    for (let tableIdx = 0; tableIdx < tables.length; tableIdx++) {
      const table = tables[tableIdx]
      if (!table || typeof table !== 'object') continue
      visitTable(schema, schemaIdx, schemaName, table, tableIdx)
    }
  }

  const commonFields = common?.common_used_fields && typeof common.common_used_fields === 'object'
    ? common.common_used_fields
    : {}
  for (const [fieldName, field] of Object.entries(commonFields)) {
    if (!field || typeof field !== 'object') continue
    const resolved = resolveField(field, common)
    const comment = asText(resolved.comment)
    const detail = fieldTypeText(field, resolved)
    push(
      {
        id: `common-field:${fieldName}`,
        kind: 'commonField',
        name: fieldName,
        path: '',
        comment: comment || undefined,
        detail: detail || undefined,
        fieldName,
        matchedField: 'name',
        score: 0,
      },
      [
        { field: 'name', text: fieldName },
        { field: 'comment', text: comment },
        { field: 'detail', text: detail },
        { field: 'extra', text: fieldExtraText(field, resolved, { name: '', comment: '', fields: [], indexes: [] }) },
      ],
    )
  }

  const unifiedTypes = Array.isArray(common?.unified_types) ? common!.unified_types! : []
  for (const unifiedType of unifiedTypes) {
    if (!unifiedType || typeof unifiedType !== 'object') continue
    const typeName = asText(unifiedType.name)
    const description = asText(unifiedType.description)
    const dialectTypes = [unifiedType.mysql?.type, unifiedType.postgresql?.type, unifiedType.sqlite?.type]
      .map(asText)
      .filter(Boolean)
      .join(' ')
    push(
      {
        id: `unified-type:${typeName}`,
        kind: 'unifiedType',
        name: typeName,
        path: '',
        comment: description || undefined,
        typeName,
        matchedField: 'name',
        score: 0,
      },
      [
        { field: 'name', text: typeName },
        { field: 'comment', text: description },
        { field: 'extra', text: dialectTypes },
      ],
    )
  }

  hits.sort((a, b) => compareHits(a, b, order))
  const total = hits.length
  return { hits: limit >= 0 ? hits.slice(0, limit) : hits, total }
}