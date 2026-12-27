import { toRaw, type Ref } from 'vue'
import type { CommonConfig, Schema } from 'schema-editor-core/types/schema'
import type { SqlDialect } from 'schema-editor-core/utils/sql-generator/shared'
import { parseCreateTableStatements, detectDialect } from 'schema-editor-core/utils/sql-parser'
import type { ParsedTable, ParseMessage } from 'schema-editor-core/utils/sql-parser'
import { DEFAULT_UNIFIED_TYPES } from 'schema-editor-core/utils/unified-types'
import { affectedDatabase, affectedSchema, affectedSql, affectedTable, type Command } from 'schema-editor-core/core/history/command'
import { buildImportedTables, uniqueImportName } from 'schema-editor-core/core/import/sql-import'
import { captureValue, cloneValue, diskName } from './editor-action-utils'

export interface ImportSqlDeps {
  showImportSqlModal: Ref<boolean>
  importSqlText: Ref<string>
  importSqlDialect: Ref<'auto' | SqlDialect>
  /** Whether to try matching column types against the project's unified types; off by default */
  importSqlMatchUnifiedTypes: Ref<boolean>
  /** Per-column unified type overrides keyed by `${tableIndex}:${columnIndex}`; null means keep the raw SQL type */
  importSqlUnifiedTypeChoices: Record<string, string | null>
  importSqlParsedTables: Ref<ParsedTable[]>
  importSqlErrors: Ref<ParseMessage[]>
  importSqlTargetMode: Ref<'new' | 'existing'>
  importSqlTargetSchemaIdx: Ref<number>
  importSqlNewSchemaName: Ref<string>
  importSqlDetectedSchema: Ref<string | null>
  importSqlTableNameEdits: Record<number, string>
  commonConfig: Ref<CommonConfig | null>
  schemas: Schema[]
  selectedSchemaIdx: Ref<number>
  selectedTableIdx: Ref<number>
  syncSchemaOrder: () => void
  executeCommand: (cmd: Command) => void
  showToast: (msg: string) => void
  t: (key: string, options?: Record<string, unknown>) => string
}

export function createImportSqlActions(deps: ImportSqlDeps) {
  const {
    showImportSqlModal,
    importSqlText,
    importSqlDialect,
    importSqlMatchUnifiedTypes,
    importSqlUnifiedTypeChoices,
    importSqlParsedTables,
    importSqlErrors,
    importSqlTargetMode,
    importSqlTargetSchemaIdx,
    importSqlNewSchemaName,
    importSqlDetectedSchema,
    importSqlTableNameEdits,
    commonConfig,
    schemas,
    selectedSchemaIdx,
    selectedTableIdx,
    syncSchemaOrder,
    executeCommand,
    showToast,
    t,
  } = deps

  // ===== Import SQL =====

  function clearUnifiedTypeChoices() {
    for (const key of Object.keys(importSqlUnifiedTypeChoices)) {
      delete importSqlUnifiedTypeChoices[key]
    }
  }

  function openImportSqlModal(targetSchemaIdx?: number) {
    showImportSqlModal.value = true
    importSqlText.value = ''
    importSqlParsedTables.value = []
    importSqlErrors.value = []
    importSqlDialect.value = 'auto'
    importSqlMatchUnifiedTypes.value = false
    importSqlDetectedSchema.value = null
    clearUnifiedTypeChoices()
    importSqlTargetMode.value = targetSchemaIdx !== undefined ? 'existing' : 'new'
    importSqlTargetSchemaIdx.value = targetSchemaIdx ?? -1
    importSqlNewSchemaName.value = 'imported'
    // Clear table name edits
    for (const key of Object.keys(importSqlTableNameEdits)) {
      delete importSqlTableNameEdits[Number(key)]
    }
  }

  function parseImportSql() {
    // Parsed tables are rebuilt on every parse, so per-column type choices computed against the old parse no longer apply.
    clearUnifiedTypeChoices()
    const text = importSqlText.value.trim()
    if (!text) {
      importSqlParsedTables.value = []
      importSqlErrors.value = []
      importSqlDetectedSchema.value = null
      return
    }

    try {
      const result = parseCreateTableStatements(text)
      importSqlParsedTables.value = result.tables
      importSqlErrors.value = result.messages

      // If detecting the dialect automatically, use the detection result
      if (importSqlDialect.value === 'auto') {
        const detected = detectDialect(text)
        if (detected !== 'unknown') {
          importSqlDialect.value = detected
        }
      }

      // Detect the schema in the SQL and configure the import target automatically
      const parsedSchemas = new Set(
        result.tables
          .map(t => t.schema)
          .filter((s): s is string => !!s)
      )
      if (parsedSchemas.size > 0) {
        const sqlSchema = [...parsedSchemas][0]!
        importSqlDetectedSchema.value = sqlSchema
        // Try to match an existing schema
        const existingIdx = schemas.findIndex(s => s.schema === sqlSchema)
        if (existingIdx >= 0) {
          importSqlTargetMode.value = 'existing'
          importSqlTargetSchemaIdx.value = existingIdx
        } else {
          importSqlTargetMode.value = 'new'
          importSqlNewSchemaName.value = sqlSchema
        }
      } else {
        importSqlDetectedSchema.value = null
      }
    } catch (e) {
      importSqlParsedTables.value = []
      importSqlErrors.value = [{
        type: 'error',
        message: e instanceof Error ? e.message : String(e),
        line: 0,
        column: 0,
      }]
    }
  }

  function confirmImportSql() {
    const dialect: SqlDialect = importSqlDialect.value === 'auto' ? 'mysql' : importSqlDialect.value
    // An empty unified type list makes the type mapper fall back to the raw SQL type, so opting out keeps field_type as-is.
    const unifiedTypes = importSqlMatchUnifiedTypes.value
      ? (commonConfig.value?.unified_types ?? DEFAULT_UNIFIED_TYPES)
      : []

    // Read renames using the original parse indexes before filtering out invalid tables, so leading empty tables cannot shift edit indexes.
    const tables = buildImportedTables(importSqlParsedTables.value, importSqlTableNameEdits, dialect, unifiedTypes, importSqlUnifiedTypeChoices)

    if (tables.length === 0) {
      showToast(t('importSqlModal.noValidTables'))
      return
    }

    const isNew = importSqlTargetMode.value === 'new'
    const targetIndex = importSqlTargetSchemaIdx.value
    const target = !isNew && Number.isInteger(targetIndex) ? schemas[targetIndex] : undefined
    if (!isNew && !target) {
      showToast(t('importSqlModal.selectSchema'))
      return
    }

    const schemaName = isNew
      ? uniqueImportName(importSqlNewSchemaName.value, new Set(schemas.map(schema => diskName(schema.schema))), 'imported')
      : target!.schema
    // schema.json already occupies the sibling path, so it cannot be used as a table directory name.
    const used = new Set(['schema.json', ...(target?.tables.map(table => diskName(table.name)) ?? [])])
    for (const table of tables) table.name = uniqueImportName(table.name, used, 'table')

    const schemaIndex = isNew ? schemas.length : targetIndex
    const tableIndex = target?.tables.length ?? 0
    const oldSchemaIndex = selectedSchemaIdx.value
    const oldTableIndex = selectedTableIdx.value
    // Parse results, edited input, and imported objects must all stay out of redo snapshots; identities are retained for later table commands.
    const imported = cloneValue(tables)
    const restoreTables = captureValue(imported)
    const newSchema: Schema = { schema: schemaName, tables: imported }
    const restoreSchema = captureValue(newSchema)
    const affected = [
      ...(isNew ? [affectedDatabase()] : []),
      affectedSchema(schemaName),
      ...imported.map(table => affectedTable(schemaName, table.name)),
      affectedSql(),
    ]

    executeCommand({
      label: t('importSqlModal.title'),
      // Batch structural commands must not coalesce.
      apply() {
        if (isNew) {
          schemas.splice(schemaIndex, 0, restoreSchema())
          syncSchemaOrder()
        } else {
          target!.tables.splice(tableIndex, 0, ...restoreTables())
        }
        selectedSchemaIdx.value = schemaIndex
        selectedTableIdx.value = tableIndex
      },
      revert() {
        if (isNew) {
          const index = schemas.findIndex(schema => toRaw(schema) === newSchema)
          if (index >= 0) schemas.splice(index, 1)
          syncSchemaOrder()
        } else {
          for (const table of imported) {
            const index = target!.tables.findIndex(candidate => toRaw(candidate) === toRaw(table))
            if (index >= 0) target!.tables.splice(index, 1)
          }
        }
        selectedSchemaIdx.value = oldSchemaIndex
        selectedTableIdx.value = oldTableIndex
      },
      affectedFiles: () => affected,
    })

    showImportSqlModal.value = false
    showToast(t('importSqlModal.imported', { count: tables.length }))
  }

  return {
    openImportSqlModal,
    parseImportSql,
    confirmImportSql,
  }
}
