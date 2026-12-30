import type {
  CommonConfig,
  Field,
  Index,
  InitialData,
  Schema,
  SqlStatements,
  Table,
  UnifiedTypeDefinition,
} from '../../types/schema'
import { resolveField } from '../../utils/sql-generator/shared'
import { ALL_SQL_DIALECTS, type SqlDialect } from '../../utils/sql-generator/shared'
import { resolveIndexName } from '../../utils/sql-generator'
import { formatCommentText } from '../../utils/table-comment-utils'

export type GlobalSearchKind =
  | 'schema'
  | 'table'
  | 'field'
  | 'index'
  | 'initialDataRow'
  | 'commonField'
  | 'unifiedType'
  | 'config'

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
  /** Effective display name: configured core name, or the resolved default name when auto-named */
  indexName: string
}

export interface InitialDataRowSearchHit extends GlobalSearchHitBase {
  kind: 'initialDataRow'
  schemaIdx: number
  tableIdx: number
  schemaName: string
  tableName: string
  /** Row index inside initialData.rows */
  rowIdx: number
  rowComment?: string
}

export interface CommonFieldSearchHit extends GlobalSearchHitBase {
  kind: 'commonField'
  fieldName: string
}

export interface UnifiedTypeSearchHit extends GlobalSearchHitBase {
  kind: 'unifiedType'
  typeName: string
}

/** Where a configuration search hit navigates to */
export type ConfigSearchTarget =
  | { kind: 'projectConfig'; tab: string }
  | { kind: 'schema'; schemaIdx: number }
  | { kind: 'table'; schemaIdx: number; tableIdx: number; tab?: 'structure' | 'initial-data' }

/** Project-level or table-level configuration item supplied by the UI layer (localized label + current value) */
export interface ConfigSearchEntry {
  key: string
  label: string
  value?: string
  /** Section / breadcrumb displayed on the right side of the result (e.g. localized settings tab name) */
  section?: string
  /** Extra searchable keywords (config key names, raw option values, aliases) */
  keywords?: string
  target: ConfigSearchTarget
}

export interface ConfigSearchHit extends GlobalSearchHitBase {
  kind: 'config'
  configKey: string
  target: ConfigSearchTarget
}

export type GlobalSearchHit =
  | SchemaSearchHit
  | TableSearchHit
  | FieldSearchHit
  | IndexSearchHit
  | InitialDataRowSearchHit
  | CommonFieldSearchHit
  | UnifiedTypeSearchHit
  | ConfigSearchHit

export interface GlobalSearchSource {
  common?: CommonConfig | null
  schemas: readonly Schema[]
  /** initialDataMap from the editor store, keyed by `${schema}/${table}` */
  initialData?: ReadonlyMap<string, InitialData>
  /** Configuration items built by the UI (project settings, initial-data options, ...) */
  configEntries?: readonly ConfigSearchEntry[]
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
  initialDataRow: 4,
  commonField: 5,
  unifiedType: 6,
  config: 7,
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

function stringifyValue(value: unknown): string {
  if (value == null) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return String(value)
  try {
    return JSON.stringify(value) ?? ''
  } catch {
    return String(value)
  }
}

/** Collapse whitespace and cap length for one-line previews */
function snippet(text: string, maxLength: number): string {
  const cleaned = text.replace(/\s+/g, ' ').trim()
  return cleaned.length > maxLength ? `${cleaned.slice(0, maxLength - 1)}…` : cleaned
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

function fieldExtraParts(field: Field, resolved: Field, commentBefore?: unknown): string[] {
  const parts: string[] = []
  if (commentBefore !== undefined) {
    const before = commentBeforeText(commentBefore)
    if (before) parts.push(before)
  }
  for (const option of field.comment_options ?? resolved.comment_options ?? []) {
    if (!option || typeof option !== 'object') continue
    const values = [option.value, option.mysql, option.postgresql, option.sqlite]
      .map(asText)
      .filter(Boolean)
    const label = asText(option.label)
    if (label || values.length) parts.push(`${[...new Set(values)].join('/')}=${label}`)
  }
  const addOverride = (label: string, override: Field['mysql'] | Field['postgresql'] | Field['sqlite']) => {
    if (!override || typeof override !== 'object') return
    const bits: string[] = []
    if (override.field_type) bits.push(asText(override.field_type))
    if (override.field_length != null) bits.push(`length=${override.field_length}`)
    if (override.field_scale != null) bits.push(`scale=${override.field_scale}`)
    if (override.default !== undefined) bits.push(`default=${stringifyValue(override.default)}`)
    if (bits.length) parts.push(`${label}: ${bits.join(' ')}`)
  }
  addOverride('mysql', field.mysql)
  addOverride('postgresql', field.postgresql)
  addOverride('sqlite', field.sqlite)
  if (field.field_length != null && !field.field_length_disabled) parts.push(`length=${field.field_length}`)
  if (field.field_scale != null && !field.field_scale_disabled) parts.push(`scale=${field.field_scale}`)
  if (field.primary_key) parts.push('primary_key')
  if (field.not_null) parts.push('not_null')
  if (field.quote_default !== undefined) parts.push(`quote_default=${field.quote_default}`)
  if (field.comment_options_enabled) parts.push('comment_options_enabled')
  if (field.is_commented_out) parts.push('is_commented_out')
  if (field.default !== undefined) parts.push(`default=${stringifyValue(field.default)}`)
  if (field.on_update_current_timestamp) {
    const precision = field.on_update_current_timestamp_precision
    parts.push(`ON UPDATE CURRENT_TIMESTAMP${precision != null ? `(${precision})` : ''}`)
  }
  return parts.filter(Boolean)
}

function sqlStatementsParts(pre?: SqlStatements, post?: SqlStatements): string[] {
  const parts: string[] = []
  for (const dialect of ALL_SQL_DIALECTS) {
    const preSql = pre?.[dialect]
    if (preSql) parts.push(`${dialect} pre_sql: ${preSql}`)
    const postSql = post?.[dialect]
    if (postSql) parts.push(`${dialect} post_sql: ${postSql}`)
  }
  return parts
}

function tableExtraParts(table: Table): string[] {
  const parts: string[] = []
  const mysql = table.mysql
  if (mysql && typeof mysql === 'object') {
    const bits: string[] = []
    if (mysql.mysql_engine) bits.push(`engine=${mysql.mysql_engine}`)
    if (mysql.mysql_charset) bits.push(`charset=${mysql.mysql_charset}`)
    if (mysql.mysql_collation) bits.push(`collation=${mysql.mysql_collation}`)
    if (bits.length) parts.push(`MySQL: ${bits.join(' ')}`)
  }
  if (table.partition && typeof table.partition === 'object') {
    for (const dialect of ALL_SQL_DIALECTS) {
      const partition = table.partition[dialect]
      if (!partition || typeof partition !== 'object') continue
      const bits: string[] = []
      if (partition.strategy) bits.push(asText(partition.strategy))
      if (Array.isArray(partition.columns) && partition.columns.length) {
        bits.push(`(${partition.columns.map(asText).join(', ')})`)
      }
      if (partition.expression) bits.push(asText(partition.expression))
      if (bits.length) parts.push(`partition ${dialect}: ${bits.join(' ')}`)
    }
  }
  parts.push(...sqlStatementsParts(table.pre_sql, table.post_sql))
  return parts.filter(Boolean)
}

function indexCoreName(name: unknown): string {
  return asText(name).replace('{pre}', '').replace('{post}', '')
}

function indexColumnsText(index: Index): string {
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

function indexColumnOverridesText(index: Index): string {
  if (!Array.isArray(index.columns)) return ''
  const parts: string[] = []
  for (const column of index.columns) {
    if (!column || typeof column !== 'object') continue
    for (const dialect of ALL_SQL_DIALECTS) {
      const sort = column[dialect]?.sort_order
      if (sort) parts.push(`${dialect} ${asText(column.name)} ${sort}`)
    }
  }
  return parts.join('\n')
}

function indexExtraText(index: Index): string {
  const parts: string[] = []
  if (index.type) parts.push(`type=${index.type}`)
  if (index.use_default_name) parts.push('use default name')
  if (index.active_only) parts.push('active_only')
  if (index.using) parts.push(asText(index.using))
  if (index.pre_comment) parts.push(asText(index.pre_comment))
  const logicalDelete = index.logical_delete
  if (logicalDelete && typeof logicalDelete === 'object') {
    if (logicalDelete.enabled !== undefined) parts.push(`logical_delete.enabled=${logicalDelete.enabled}`)
    if (logicalDelete.field) parts.push(`logical_delete.field=${logicalDelete.field}`)
    if (logicalDelete.mode) parts.push(`logical_delete.mode=${logicalDelete.mode}`)
    if (logicalDelete.predicate) parts.push(`logical_delete.predicate=${logicalDelete.predicate}`)
    if (logicalDelete.mysql_strategy) parts.push(`logical_delete.mysql_strategy=${logicalDelete.mysql_strategy}`)
  }
  for (const dialect of ALL_SQL_DIALECTS) {
    const override = index[dialect]
    if (!override || typeof override !== 'object') continue
    if (override.type) parts.push(`${dialect} type=${override.type}`)
    if (override.name) parts.push(`${dialect} name=${indexCoreName(override.name)}`)
    if ('using' in override && override.using) parts.push(`${dialect} using=${override.using}`)
    if ('where' in override && override.where) parts.push(`${dialect} where=${override.where}`)
  }
  return parts.filter(Boolean).join('\n')
}

function safeResolveIndexNames(index: Index, tableName: string): { dialect: SqlDialect; name: string }[] {
  const columns = Array.isArray(index.columns)
    ? index.columns.filter(column => column && typeof column === 'object')
    : []
  const safeIndex: Index = { ...index, columns }
  const out: { dialect: SqlDialect; name: string }[] = []
  for (const dialect of ALL_SQL_DIALECTS) {
    try {
      const name = resolveIndexName(safeIndex, dialect, tableName)
      if (name) out.push({ dialect, name })
    } catch {
      // Malformed legacy index data should never break global search
    }
  }
  return out
}

function unifiedTypeMappingText(unifiedType: UnifiedTypeDefinition): string {
  const parts: string[] = []
  for (const dialect of ALL_SQL_DIALECTS) {
    const mapping = unifiedType[dialect]
    if (!mapping || !mapping.type) continue
    const args: string[] = []
    if (mapping.length != null) {
      args.push(String(mapping.length))
      if (mapping.scale != null) args.push(String(mapping.scale))
    }
    const suffix = args.length ? `(${args.join(',')})` : ''
    parts.push(`${dialect}: ${mapping.type}${suffix}`)
  }
  return parts.join(' · ')
}

function compareHits(a: GlobalSearchHit, b: GlobalSearchHit, order: Map<string, number>): number {
  if (b.score !== a.score) return b.score - a.score
  if (a.kind !== b.kind) return KIND_ORDER[a.kind] - KIND_ORDER[b.kind]
  return (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0)
}

/**
 * Search schemas, tables, fields, indexes, initial data rows, project-level config (common fields / unified types / settings).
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
  const initialData = source.initialData

  const push = (hit: GlobalSearchHit, texts: readonly SearchableText[], extraPreview?: string) => {
    const evaluated = evaluateCandidate(texts, tokens)
    if (!evaluated) return
    order.set(hit.id, order.size)
    const nextHit: GlobalSearchHit = { ...hit, score: evaluated.score, matchedField: evaluated.matchedField }
    if (evaluated.matchedField === 'extra' && extraPreview) nextHit.detail = extraPreview
    hits.push(nextHit)
  }

  const visitTable = (schema: Schema, schemaIdx: number, schemaName: string, table: Table, tableIdx: number) => {
    const tableName = asText(table.name)
    const tablePath = schemaName ? `${schemaName}.${tableName}` : tableName
    const tableComment = asText(table.comment)
    const tableBefore = commentBeforeText(table.comment_before_table)
    const tableExtra = tableExtraParts(table)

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
        { field: 'extra', text: tableExtra.join('\n') },
      ],
      snippet(tableExtra.join(' · '), 180),
    )

    const fields: readonly Field[] = Array.isArray(table.fields) ? table.fields : []
    for (let fieldIdx = 0; fieldIdx < fields.length; fieldIdx++) {
      const field = fields[fieldIdx]
      if (!field || typeof field !== 'object') continue
      const fieldName = asText(field.field_name)
      const resolved = resolveField(field, common)
      const comment = asText(resolved.comment)
      const detail = fieldTypeText(field, resolved)
      const extraParts = fieldExtraParts(field, resolved, table.comment_before_fields?.[field.field_name])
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
          { field: 'extra', text: extraParts.join('\n') },
        ],
        snippet(extraParts.join(' · '), 180),
      )
    }

    const indexes: readonly Index[] = Array.isArray(table.indexes) ? table.indexes : []
    for (let indexIdx = 0; indexIdx < indexes.length; indexIdx++) {
      const index = indexes[indexIdx]
      if (!index || typeof index !== 'object') continue
      const coreName = indexCoreName(index.name)
      const resolvedNames = safeResolveIndexNames(index, tableName)
      const resolvedByDialect = new Map(resolvedNames.map(entry => [entry.dialect, entry.name]))
      const preferredOrder: SqlDialect[] = [
        common?.default_dialect && ALL_SQL_DIALECTS.includes(common.default_dialect)
          ? common.default_dialect
          : ALL_SQL_DIALECTS[0]!,
        ...ALL_SQL_DIALECTS.filter(dialect => dialect !== (common?.default_dialect ?? ALL_SQL_DIALECTS[0])),
      ]
      const primaryResolved = preferredOrder.map(dialect => resolvedByDialect.get(dialect)).find(Boolean) ?? ''
      const displayName = index.use_default_name ? primaryResolved : (coreName || primaryResolved)
      const columns = indexColumnsText(index)
      const comment = asText(index.comment)
      const typeText = asText(index.type)
      const extraParts = [
        ...(coreName && coreName !== displayName ? [`configured name: ${coreName}`] : []),
        ...resolvedNames
          .filter(entry => entry.name !== displayName)
          .map(entry => `${entry.dialect}: ${entry.name}`),
        indexExtraText(index),
        indexColumnOverridesText(index),
      ]
      const extraPreview = snippet(
        [
          ...(coreName && coreName !== displayName ? [`configured name: ${coreName}`] : []),
          ...resolvedNames.map(entry => `${entry.dialect}: ${entry.name}`),
          `type: ${typeText}`,
          ...(index.logical_delete?.predicate ? [`predicate: ${index.logical_delete.predicate}`] : []),
        ]
          .filter(Boolean)
          .join(' · '),
        180,
      )

      push(
        {
          id: `index:${schemaIdx}:${tableIdx}:${indexIdx}`,
          kind: 'index',
          name: displayName,
          path: tablePath,
          comment: comment || undefined,
          detail: columns || undefined,
          schemaIdx,
          tableIdx,
          indexIdx,
          schemaName,
          tableName,
          indexName: displayName,
          matchedField: 'name',
          score: 0,
        },
        [
          { field: 'name', text: displayName },
          { field: 'comment', text: comment },
          { field: 'detail', text: columns },
          { field: 'extra', text: extraParts.join('\n') },
        ],
        extraPreview,
      )
    }

    // Initial data rows (data cells, field comments, row comments)
    const data = initialData?.get(`${schemaName}/${tableName}`)
    if (data && Array.isArray(data.rows)) {
      for (let rowIdx = 0; rowIdx < data.rows.length; rowIdx++) {
        const row = data.rows[rowIdx]
        if (!row || typeof row !== 'object') continue
        const rowComment = asText(row.row_comment)
        const dataEntries = row.data && typeof row.data === 'object'
          ? Object.entries(row.data).filter(([, value]) => value != null && stringifyValue(value) !== '')
          : []
        const cellTexts = dataEntries.map(([, value]) => stringifyValue(value))
        const cellSummary = dataEntries
          .map(([key, value]) => `${key}=${snippet(stringifyValue(value), 80)}`)
          .join(', ')
        const fieldCommentEntries = row.field_comments && typeof row.field_comments === 'object'
          ? Object.entries(row.field_comments).filter(([, value]) => asText(value).trim() !== '')
          : []
        const fieldCommentsText = fieldCommentEntries.map(([, value]) => asText(value)).join('\n')
        const fieldCommentsSummary = fieldCommentEntries
          .map(([key, value]) => `${key}: ${snippet(asText(value), 80)}`)
          .join(', ')
        const displayName = rowComment || snippet(cellTexts[0] ?? '', 120)
        const comment = [cellSummary, fieldCommentsSummary].filter(Boolean).join(' · ')
        push(
          {
            id: `initial-row:${schemaIdx}:${tableIdx}:${rowIdx}`,
            kind: 'initialDataRow',
            name: displayName,
            path: tablePath,
            comment: comment ? snippet(comment, 400) : undefined,
            rowComment: rowComment || undefined,
            schemaIdx,
            tableIdx,
            schemaName,
            tableName,
            rowIdx,
            matchedField: 'detail',
            score: 0,
          },
          [
            { field: 'name', text: rowComment },
            { field: 'comment', text: fieldCommentsText },
            { field: 'detail', text: cellTexts.join('\n') },
          ],
        )
      }
    }
  }

  for (let schemaIdx = 0; schemaIdx < schemas.length; schemaIdx++) {
    const schema = schemas[schemaIdx]
    if (!schema || typeof schema !== 'object') continue
    const schemaName = asText(schema.schema)
    const schemaExtra = sqlStatementsParts(schema.pre_sql, schema.post_sql)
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
      [
        { field: 'name', text: schemaName },
        { field: 'extra', text: schemaExtra.join('\n') },
      ],
      snippet(schemaExtra.join(' · '), 180),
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
    const extraParts = fieldExtraParts(field, resolved)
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
        { field: 'extra', text: extraParts.join('\n') },
      ],
      snippet(extraParts.join(' · '), 180),
    )
  }

  const unifiedTypes = Array.isArray(common?.unified_types) ? common!.unified_types! : []
  for (const unifiedType of unifiedTypes) {
    if (!unifiedType || typeof unifiedType !== 'object') continue
    const typeName = asText(unifiedType.name)
    const description = asText(unifiedType.description)
    const mappings = unifiedTypeMappingText(unifiedType)
    const dialectTypes = ALL_SQL_DIALECTS
      .map(dialect => asText(unifiedType[dialect]?.type))
      .filter(Boolean)
      .join(' ')
    const extraParts: string[] = [dialectTypes]
    if (unifiedType.quote_default !== undefined) extraParts.push(`quote_default=${unifiedType.quote_default}`)
    if (unifiedType.default_input) extraParts.push(`default_input=${unifiedType.default_input}`)
    push(
      {
        id: `unified-type:${typeName}`,
        kind: 'unifiedType',
        name: typeName,
        path: '',
        comment: description || undefined,
        detail: mappings || undefined,
        typeName,
        matchedField: 'name',
        score: 0,
      },
      [
        { field: 'name', text: typeName },
        { field: 'comment', text: description },
        { field: 'detail', text: mappings },
        { field: 'extra', text: extraParts.filter(Boolean).join('\n') },
      ],
    )
  }

  const configEntries = Array.isArray(source.configEntries) ? source.configEntries : []
  for (const entry of configEntries) {
    if (!entry || typeof entry !== 'object' || !entry.key) continue
    const label = asText(entry.label)
    const value = asText(entry.value)
    push(
      {
        id: `config:${entry.key}`,
        kind: 'config',
        name: label,
        path: asText(entry.section),
        comment: value || undefined,
        configKey: entry.key,
        target: entry.target,
        matchedField: 'name',
        score: 0,
      },
      [
        { field: 'name', text: label },
        { field: 'comment', text: value },
        { field: 'extra', text: asText(entry.keywords) },
      ],
    )
  }

  hits.sort((a, b) => compareHits(a, b, order))
  const total = hits.length
  return { hits: limit >= 0 ? hits.slice(0, limit) : hits, total }
}