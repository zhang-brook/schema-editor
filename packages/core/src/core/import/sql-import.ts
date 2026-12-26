import type { Field, Index, Table, UnifiedTypeDefinition } from '../../types/schema'
import type { SqlDialect } from '../../utils/sql-generator/shared'
import { convertColumnToField, type ParsedTable } from '../../utils/sql-parser'
import { diskName, sanitizeName } from '../workspace/layout'

/**
 * Convert a parsed CREATE TABLE definition into the project's Table structure:
 * fields come from columns, column-level UNIQUE and table-level constraints become indexes,
 * and primary keys are carried by field flags (the SQL generators always emit PRIMARY KEY from them).
 */
export function parsedTableToTable(
  parsed: ParsedTable,
  dialect: SqlDialect,
  unifiedTypes: UnifiedTypeDefinition[],
): Table {
  const fields: Field[] = parsed.columns.map(col => convertColumnToField(col, dialect, unifiedTypes))

  const indexes: Index[] = []

  // Handle column-level UNIQUE: convert it into a table-level index
  for (const col of parsed.columns) {
    if (col.unique) {
      // Check whether a table-level constraint already covers it
      const alreadyCovered = parsed.constraints.some(
        c => c.type === 'UNIQUE' && c.columns.length === 1 && c.columns[0]!.name === col.name,
      )
      if (!alreadyCovered) {
        indexes.push({
          name: `uk_${col.name}`,
          type: 'unique',
          columns: [{ name: col.name }],
        })
      }
    }
  }

  // Convert table-level constraints
  for (const constraint of parsed.constraints) {
    if (constraint.columns.length === 0) continue

    // Primary keys are carried only by field flags: the SQL generator always emits the PRIMARY KEY clause from field.primary_key
    if (constraint.type === 'PRIMARY_KEY') {
      for (const col of constraint.columns) {
        const field = fields.find(f => f.field_name === col.name)
        if (field) {
          field.primary_key = true
          field.not_null = true
        }
      }
      continue
    }

    const index: Index = {
      type: 'index',
      columns: constraint.columns.map(c => ({
        name: c.name,
        sort_order: c.sortOrder,
      })),
    }

    if (constraint.name) {
      index.name = constraint.name
    }

    if (constraint.using) {
      index.using = constraint.using
    }

    if (constraint.comment) {
      index.comment = constraint.comment
    }

    // Set dialect overrides according to the constraint type
    if (constraint.type === 'UNIQUE') {
      index.type = 'unique'
    } else if (constraint.type === 'FULLTEXT') {
      index.mysql = { type: 'fulltext' }
    } else if (constraint.type === 'SPATIAL') {
      index.mysql = { type: 'spatial' }
    }

    indexes.push(index)
  }

  // Build the Table object
  const table: Table = {
    name: parsed.name,
    comment: parsed.comment || parsed.options.comment || '',
    fields,
    indexes,
  }

  // MySQL table options
  if (dialect === 'mysql' && (parsed.options.engine || parsed.options.charset || parsed.options.collation)) {
    table.mysql = {}
    if (parsed.options.engine) table.mysql.mysql_engine = parsed.options.engine
    if (parsed.options.charset) table.mysql.mysql_charset = parsed.options.charset
    if (parsed.options.collation) table.mysql.mysql_collation = parsed.options.collation
  }

  return table
}

/**
 * Build the tables for an SQL import: skip statements without columns or constraints (keeping the original
 * indexes so name edits still line up), then apply any user-edited table names.
 */
export function buildImportedTables(
  parsedTables: readonly ParsedTable[],
  tableNameEdits: Readonly<Record<number, string>>,
  dialect: SqlDialect,
  unifiedTypes: UnifiedTypeDefinition[],
): Table[] {
  return parsedTables
    .map((parsed, index) => ({ parsed, editedName: tableNameEdits[index]?.trim() }))
    .filter(({ parsed }) => parsed.columns.length > 0 || parsed.constraints.length > 0)
    .map(({ parsed, editedName }) => {
      const table = parsedTableToTable(parsed, dialect, unifiedTypes)
      if (editedName) table.name = editedName
      return table
    })
}

/**
 * Avoid collisions with the original name, the sanitized disk name, and case variants; keep usable original SQL names.
 * The chosen disk name is added to `used` so subsequent calls cannot collide with it.
 */
export function uniqueImportName(name: string, used: Set<string>, fallback: string): string {
  let base = name.trim() || fallback
  const disk = sanitizeName(base)
  if (!disk || disk === '.' || disk === '..' || /[. ]$/.test(disk)
    || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(disk)) base = fallback
  let candidate = base
  for (let suffix = 1; used.has(diskName(candidate)); suffix++) candidate = `${base}_${suffix}`
  used.add(diskName(candidate))
  return candidate
}