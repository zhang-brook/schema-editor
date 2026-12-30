import type { CommonConfig, Field, Index, LogicalDeleteConfig, Table } from '../../types/schema'
import type { ProjectDocuments } from '../workspace/project-documents'
import { databasePath, schemaDirectory, tableDirectory } from '../workspace/project-documents'
import {
  COMMON_FILE,
  INITIAL_DATA_FILE,
  SCHEMA_FILE,
  TABLE_FILE,
  diskName,
  validName,
} from '../workspace/layout'
import { ALL_SQL_DIALECTS, getTableColumnNames, resolveField, resolveFieldTypeForDialect, type SqlDialect } from '../../utils/sql-generator/shared'
import { mergeLogicalDelete, resolveLogicalDeletePredicate } from '../../utils/logical-delete'
import { withCommonDefaults } from '../workspace/normalization'
import { validateJsonSchema, type JsonSchema, type SchemaKeyword } from './json-schema'
import { validationMessage, type ValidationMessageKey, type ValidationMessageParams } from './messages'
import commonSchemaJson from '../../../schema/common.schema.json'
import databaseSchemaJson from '../../../schema/database.schema.json'
import schemaSchemaJson from '../../../schema/schema.schema.json'
import tableSchemaJson from '../../../schema/table.schema.json'
import initialDataSchemaJson from '../../../schema/initial-data.schema.json'

/** Severity of a validation issue */
export type ValidationSeverity = 'error' | 'warning'

/**
 * One validation issue.
 *
 * `code` is the stable machine-readable identifier (part of the public contract for the CLI and for AI agents);
 * `file` + `pointer` address the exact spot inside the on-disk project layout (RFC 6901 JSON Pointer, empty = document root).
 */
export interface ValidationIssue {
  severity: ValidationSeverity
  code: string
  file: string
  pointer: string
  /** English text for the CLI and other plain-text consumers */
  message: string
  /** Localization key + interpolation params so the editor can render this issue in the user's language */
  messageKey?: ValidationMessageKey
  messageParams?: ValidationMessageParams
}

const commonSchema = commonSchemaJson as unknown as JsonSchema
const databaseSchema = databaseSchemaJson as unknown as JsonSchema
const schemaSchema = schemaSchemaJson as unknown as JsonSchema
const tableSchema = tableSchemaJson as unknown as JsonSchema
const initialDataSchema = initialDataSchemaJson as unknown as JsonSchema

/** Map a JSON Schema keyword to its stable issue code */
const KEYWORD_CODES: Record<SchemaKeyword, string> = {
  type: 'invalid-type',
  required: 'missing-property',
  additionalProperties: 'unknown-property',
  enum: 'invalid-enum-value',
  const: 'invalid-const-value',
  anyOf: 'invalid-shape',
  minItems: 'too-few-items',
  maxItems: 'too-many-items',
}

/** current/schemas/<schema>/schema.json view of an in-memory schema: keep every raw key, derive table_order from the table list */
function schemaDocumentOf(schema: Record<string, unknown>): Record<string, unknown> {
  const { tables, ...rest } = schema
  return {
    ...rest,
    table_order: asArray(tables).map(table => (isRecord(table) ? table.name : undefined)),
  }
}

/** Structural validation: every violation escalates as an error with a keyword-derived stable code */
function validateDocument(schema: JsonSchema, file: string, value: unknown, issues: ValidationIssue[]): void {
  for (const violation of validateJsonSchema(schema, value)) {
    issues.push({
      severity: 'error',
      code: KEYWORD_CODES[violation.keyword],
      file,
      pointer: violation.pointer,
      message: violation.message,
      messageKey: violation.messageKey,
      ...(violation.messageParams ? { messageParams: violation.messageParams } : {}),
    })
  }
}

/**
 * Common config as the editor and SQL generators actually see it (shared runtime defaults applied).
 * Input documents are kept raw for structural validation, so the defaults are layered on a view here.
 */
function semanticCommonOf(common: CommonConfig | null): CommonConfig | null {
  return isRecord(common) ? withCommonDefaults(common as CommonConfig) : null
}

/** SQL dialects enabled at project level (same rule as SQL output: unset or empty means all dialects) */
function enabledDialects(common: CommonConfig | null): SqlDialect[] {
  const configured = common?.enabled_dialects
  if (!Array.isArray(configured) || configured.length === 0) return ALL_SQL_DIALECTS
  const enabled = ALL_SQL_DIALECTS.filter(dialect => configured.includes(dialect))
  return enabled.length > 0 ? enabled : ALL_SQL_DIALECTS
}

/** Whether a value is a plain JSON object (defensive: documents may come from hand-edited or AI-written JSON) */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Effective index type for a dialect (dialect override first, then the top-level type); '' when not a string */
function indexTypeFor(index: Record<string, unknown>, dialect: SqlDialect): string {
  const override = isRecord(index[dialect]) ? index[dialect].type : undefined
  const raw = override !== undefined ? override : index.type
  return typeof raw === 'string' ? raw : ''
}

/** Defensive array read: returns the value only when it really is an array */
function asArray<T = unknown>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : []
}

/** Whether an SQL snippet references the given identifier as a whole word (not as part of a longer name) */
function mentionsField(sql: string, field: string): boolean {
  if (!field || !sql) return false
  const pattern = new RegExp(`(^|[^A-Za-z0-9_])${field.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^A-Za-z0-9_]|$)`)
  return pattern.test(sql)
}

/** Case/whitespace-insensitive SQL comparison (predicates differing only in case or spacing are equivalent) */
function normalizePredicate(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLowerCase()
}

/**
 * Semantic checks for an effective logical delete configuration (only when enabled):
 * - custom mode without predicate falls back to field-name inference
 * - timestamp / flag modes compute the predicate and ignore a conflicting explicit predicate
 */
function checkLogicalDeleteConfig(cfg: LogicalDeleteConfig, file: string, pointer: string, issues: ValidationIssue[]): void {
  if (cfg.enabled !== true) return
  const mode = cfg.mode
  const field = (cfg.field ?? '').trim()
  const predicate = (cfg.predicate ?? '').trim()
  if (mode === 'custom' && !predicate) {
    issues.push({
      severity: 'warning',
      code: 'logical-delete-custom-predicate-missing',
      file,
      pointer: `${pointer}/predicate`,
      ...validationMessage('validation.logicalDeletePredicateMissing'),
    })
  }
  if ((mode === 'timestamp' || mode === 'flag') && predicate && field) {
    const expected = resolveLogicalDeletePredicate(field, { ...cfg, predicate: '' })
    if (normalizePredicate(predicate) !== normalizePredicate(expected)) {
      issues.push({
        severity: 'warning',
        code: 'logical-delete-predicate-ignored',
        file,
        pointer: `${pointer}/predicate`,
        ...validationMessage('validation.logicalDeletePredicateIgnored', { predicate, mode, expected }),
      })
    }
  }
}

/**
 * Check a schema / table name: non-empty, valid as a folder name, unique under on-disk identity.
 * Parallel names that map to the same directory (case, NFC, sanitized characters) are reported on the later one.
 */
function checkObjectName(
  name: unknown,
  kind: 'schema' | 'table',
  file: string,
  pointer: string,
  siblings: Map<string, string>,
  issues: ValidationIssue[],
): void {
  if (typeof name !== 'string' || name === '') {
    issues.push({
      severity: 'error',
      code: 'empty-name',
      file,
      pointer,
      ...validationMessage(kind === 'schema' ? 'validation.emptyNameSchema' : 'validation.emptyNameTable'),
    })
    return
  }
  if (!validName(name)) {
    issues.push({
      severity: 'error',
      code: 'invalid-name',
      file,
      pointer,
      ...validationMessage(kind === 'schema' ? 'validation.invalidNameSchema' : 'validation.invalidNameTable', { name }),
    })
  }
  const disk = diskName(name)
  if (!disk) return
  const existing = siblings.get(disk)
  if (existing !== undefined) {
    const collision = existing !== name
    const key: ValidationMessageKey = collision
      ? (kind === 'schema' ? 'validation.schemaNameCollision' : 'validation.tableNameCollision')
      : (kind === 'schema' ? 'validation.duplicateSchemaName' : 'validation.duplicateTableName')
    issues.push({
      severity: 'error',
      code: 'duplicate-name',
      file,
      pointer,
      ...validationMessage(key, collision ? { name, existing, disk } : { name }),
    })
    return
  }
  siblings.set(disk, name)
}

/** Semantic checks for a single table: names, fields, indexes and its initial data */
function validateTable(
  table: unknown,
  tableFile: string,
  tableDir: string,
  common: CommonConfig | null,
  dialects: SqlDialect[],
  usedTableNames: Map<string, string>,
  initialData: unknown,
  issues: ValidationIssue[],
): void {
  if (!isRecord(table)) return
  const tableName = typeof table.name === 'string' ? table.name : ''
  const tableLabel = tableName || '(unnamed)'
  checkObjectName(table.name, 'table', tableFile, '/name', usedTableNames, issues)

  // ===== Fields =====
  const fieldNames = new Set<string>()
  const unifiedTypes = asArray<{ name?: unknown }>(common?.unified_types)
  const commonFields = isRecord(common?.common_used_fields) ? common.common_used_fields : {}
  asArray(table.fields).forEach((field, i) => {
    if (!isRecord(field)) return
    const pointer = `/fields/${i}`
    const fieldName = typeof field.field_name === 'string' ? field.field_name : ''
    if (!fieldName) {
      issues.push({ severity: 'error', code: 'empty-name', file: tableFile, pointer: `${pointer}/field_name`, ...validationMessage('validation.emptyNameField') })
    } else if (fieldNames.has(fieldName)) {
      issues.push({
        severity: 'error',
        code: 'duplicate-name',
        file: tableFile,
        pointer: `${pointer}/field_name`,
        ...validationMessage('validation.duplicateFieldName', { field: fieldName, table: tableLabel }),
      })
    } else {
      fieldNames.add(fieldName)
    }

    // Placeholder referencing a project-level common field
    if (field.use_common_used_fields) {
      if (!fieldName || !Object.hasOwn(commonFields, fieldName)) {
        issues.push({
          severity: 'error',
          code: 'common-field-missing',
          file: tableFile,
          pointer: `${pointer}/field_name`,
          ...validationMessage('validation.commonFieldMissing', { field: fieldName }),
        })
        return
      }
    }

    const resolved = resolveField(field as unknown as Field, common)

    // unified_type must name a type declared in common.json
    if (!field.use_common_used_fields && typeof resolved.unified_type === 'string' && resolved.unified_type !== '') {
      if (!unifiedTypes.some(ut => ut && ut.name === resolved.unified_type)) {
        issues.push({
          severity: 'warning',
          code: 'unified-type-unknown',
          file: tableFile,
          pointer: `${pointer}/unified_type`,
          ...validationMessage('validation.unifiedTypeUnknown', { type: resolved.unified_type }),
        })
      }
    }

    // Every enabled dialect must resolve to a non-empty SQL type
    const missing = dialects.filter(dialect => !resolveFieldTypeForDialect(resolved, dialect, common).type)
    if (missing.length > 0) {
      issues.push({
        severity: 'error',
        code: 'field-type-missing',
        file: tableFile,
        pointer,
        ...validationMessage('validation.fieldTypeMissing', { field: fieldName || `#${i}`, dialects: missing.join(', ') }),
      })
    }
  })

  // ===== Indexes =====
  const indexNames = new Set<string>()
  asArray(table.indexes).forEach((index, j) => {
    if (!isRecord(index)) return
    const pointer = `/indexes/${j}`

    // Index type: only "index" and "unique" are understood by every generator; anything else degrades to a plain index
    const unknownTypes = [...new Set(
      dialects.map(dialect => indexTypeFor(index, dialect)).filter(type => type !== 'index' && type !== 'unique'),
    )]
    if (unknownTypes.length > 0) {
      issues.push({
        severity: 'warning',
        code: 'index-type-unknown',
        file: tableFile,
        pointer: `${pointer}/type`,
        ...validationMessage('validation.indexTypeUnknown', { types: unknownTypes.map(type => `"${type}"`).join(', ') }),
      })
    }

    // Index columns must reference existing fields
    asArray(index.columns).forEach((column, k) => {
      const columnName = isRecord(column) && typeof column.name === 'string' ? column.name : ''
      if (!columnName) {
        issues.push({
          severity: 'error',
          code: 'empty-name',
          file: tableFile,
          pointer: `${pointer}/columns/${k}/name`,
          ...validationMessage('validation.emptyNameIndexColumn'),
        })
        return
      }
      if (!fieldNames.has(columnName)) {
        issues.push({
          severity: 'error',
          code: 'index-column-missing',
          file: tableFile,
          pointer: `${pointer}/columns/${k}/name`,
          ...validationMessage('validation.indexColumnMissing', { column: columnName, table: tableLabel }),
        })
      }
    })

    // Explicit index names must stay unique inside a table
    if (!index.use_default_name && typeof index.name === 'string' && index.name !== '') {
      if (indexNames.has(index.name)) {
        issues.push({
          severity: 'error',
          code: 'duplicate-name',
          file: tableFile,
          pointer: `${pointer}/name`,
          ...validationMessage('validation.duplicateIndexName', { index: index.name, table: tableLabel }),
        })
      } else {
        indexNames.add(index.name)
      }
    }

    // active_only only changes unique indexes
    if (index.active_only === true) {
      const plain = dialects.filter(dialect => indexTypeFor(index, dialect) !== 'unique')
      if (plain.length > 0) {
        issues.push({
          severity: 'warning',
          code: 'active-only-not-unique',
          file: tableFile,
          pointer: `${pointer}/active_only`,
          ...validationMessage('validation.activeOnlyNotUnique', { dialects: plain.join(', ') }),
        })
      }
    }

    // Logical delete × unique index checks
    const ld = mergeLogicalDelete(index as unknown as Index, common)
    const ldField = (ld.field ?? '').trim()
    const ldAppliesToTable = ld.enabled === true && ldField !== '' && getTableColumnNames(table as unknown as Table, common).includes(ldField)
    const overrideWhere = (dialect: SqlDialect): string => {
      if (dialect === 'mysql') return ''
      const override = index[dialect]
      return isRecord(override) && typeof override.where === 'string' ? override.where.trim() : ''
    }

    // Index-level logical delete override: only flag problems introduced by the override itself
    // (project-level issues are already reported on common.json)
    if (isRecord(index.logical_delete) && ('mode' in index.logical_delete || 'predicate' in index.logical_delete)) {
      checkLogicalDeleteConfig(ld, tableFile, `${pointer}/logical_delete`, issues)
    }

    if (ldAppliesToTable) {
      const uniqueDialects = dialects.filter(dialect => indexTypeFor(index, dialect) === 'unique')
      if (index.active_only === true) {
        // Partial-index predicate (PostgreSQL / SQLite `where`): the not-deleted predicate is appended automatically,
        // so naming the logical delete field inside `where` is redundant.
        for (const dialect of uniqueDialects) {
          if (dialect !== 'mysql' && mentionsField(overrideWhere(dialect), ldField)) {
            issues.push({
              severity: 'warning',
              code: 'where-includes-logical-delete-field',
              file: tableFile,
              pointer: `${pointer}/${dialect}/where`,
              ...validationMessage('validation.whereIncludesLogicalDeleteField', { field: ldField }),
            })
          }
        }
      } else if (uniqueDialects.length > 0) {
        // Unique index without active_only on a table that has the logical delete field:
        // soft-deleted rows keep occupying the business key unless the predicate is written in `where` by hand.
        const unguarded = uniqueDialects.filter(dialect => !mentionsField(overrideWhere(dialect), ldField))
        if (unguarded.length > 0) {
          issues.push({
            severity: 'warning',
            code: 'active-only-missing',
            file: tableFile,
            pointer: `${pointer}/active_only`,
            ...validationMessage('validation.activeOnlyMissing', { field: ldField, dialects: unguarded.join(', ') }),
          })
        }
      }
    }
  })

  // ===== Initial data =====
  if (initialData === undefined || initialData === null) return
  const initialFile = `${tableDir}/${INITIAL_DATA_FILE}`
  validateDocument(initialDataSchema, initialFile, initialData, issues)
  if (!isRecord(initialData)) return
  // The INSERT generators only emit columns that exist as fields; extra keys in row.data are silently ignored
  const unknownColumns = new Set<string>()
  for (const row of asArray(initialData.rows)) {
    const data = isRecord(row) ? row.data : undefined
    if (!isRecord(data)) continue
    for (const key of Object.keys(data)) {
      if (!fieldNames.has(key)) unknownColumns.add(key)
    }
  }
  for (const key of unknownColumns) {
    issues.push({
      severity: 'warning',
      code: 'initial-data-field-unknown',
      file: initialFile,
      pointer: '/rows',
      ...validationMessage('validation.initialDataFieldUnknown', { column: key, table: tableLabel }),
    })
  }
}

/**
 * Validate a project's documents: structural validation against the generated JSON Schemas
 * plus semantic checks that the schemas alone cannot express (name rules, cross references, type resolution).
 *
 * Pure and side-effect free: takes the in-memory project state (raw documents as edited, not serialized output),
 * so unknown properties are still visible to the validator.
 * Returns every issue found; an empty array means the project is valid.
 */
export function validateProject(project: ProjectDocuments): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  const common = project.common
  const schemas = asArray(project.schemas)

  // ===== common.json =====
  if (common && !isRecord(common)) {
    issues.push({
      severity: 'error',
      code: 'invalid-type',
      file: COMMON_FILE,
      pointer: '',
      ...validationMessage('validation.type', { expected: 'object', actual: Array.isArray(common) ? 'array' : typeof common }),
    })
  } else if (common) {
    // schema_order lives in current/database.json; the in-memory config keeps it for ordering, so drop it here
    const { schema_order: _schemaOrder, ...commonDocument } = common
    validateDocument(commonSchema, COMMON_FILE, commonDocument, issues)
  } else {
    issues.push({ severity: 'error', code: 'missing-document', file: COMMON_FILE, pointer: '', ...validationMessage('validation.missingDocument', { file: COMMON_FILE }) })
  }

  // ===== current/database.json =====
  validateDocument(databaseSchema, databasePath, { schema_order: schemas.map(schema => (isRecord(schema) ? schema.schema : undefined)) }, issues)

  const dialects = enabledDialects(common)
  const semanticCommon = semanticCommonOf(common)
  if (isRecord(semanticCommon?.logical_delete)) {
    checkLogicalDeleteConfig(semanticCommon.logical_delete as LogicalDeleteConfig, COMMON_FILE, '/logical_delete', issues)
  }
  const usedSchemaNames = new Map<string, string>()

  schemas.forEach(schema => {
    if (!isRecord(schema)) return
    const schemaName = typeof schema.schema === 'string' ? schema.schema : ''
    const schemaDir = schemaDirectory(schemaName)
    const schemaFile = `${schemaDir}/${SCHEMA_FILE}`
    validateDocument(schemaSchema, schemaFile, schemaDocumentOf(schema), issues)
    checkObjectName(schema.schema, 'schema', schemaFile, '/schema', usedSchemaNames, issues)

    const usedTableNames = new Map<string, string>()
    for (const table of asArray(schema.tables)) {
      if (!isRecord(table)) continue
      const tableName = typeof table.name === 'string' ? table.name : ''
      const tableDir = tableDirectory(schemaName, tableName)
      const tableFile = `${tableDir}/${TABLE_FILE}`
      validateDocument(tableSchema, tableFile, table, issues)
      const initialKey = `${schemaName}/${tableName}`
      validateTable(table, tableFile, tableDir, semanticCommon, dialects, usedTableNames, project.initialData.get(initialKey), issues)
    }
  })

  return issues
}

/** Issues that must be fixed before SQL output can be trusted; warnings never block */
export function validationErrors(issues: readonly ValidationIssue[]): ValidationIssue[] {
  return issues.filter(issue => issue.severity === 'error')
}