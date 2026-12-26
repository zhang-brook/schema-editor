import type { InitialData, Table } from '../../types/schema'
import { ALL_SQL_DIALECTS } from '../../utils/sql-generator/shared'

/**
 * Remove references to deleted fields from a table:
 * indexes lose the columns and are dropped when empty; comment_before_fields entries are removed.
 * Initial rows and partition expressions are deliberately preserved (same behavior as the editor always had).
 */
export function removeFieldReferences(table: Table, names: readonly string[]): void {
  const removedNames = new Set(names.filter(Boolean))
  // Iterate over a snapshot: the loop removes indexes that become empty
  for (const index of table.indexes.slice()) {
    if (!index.columns.some(col => removedNames.has(col.name))) continue
    index.columns = index.columns.filter(col => !removedNames.has(col.name))
    if (!index.columns.length) {
      const position = table.indexes.indexOf(index)
      if (position >= 0) table.indexes.splice(position, 1)
    }
  }
  if (table.comment_before_fields) {
    for (const name of names) delete table.comment_before_fields[name]
    if (!Object.keys(table.comment_before_fields).length) delete table.comment_before_fields
  }
}

/** Rename a key in a plain record while keeping its position and dropping any pre-existing entry under the new name. */
export function renameRecordKey(record: Record<string, unknown> | undefined, oldName: string, newName: string): void {
  if (!record || !Object.hasOwn(record, oldName)) return
  const entries = Object.entries(record).filter(([key]) => key !== newName).map(([key, value]) => [key === oldName ? newName : key, value])
  for (const key of Object.keys(record)) delete record[key]
  Object.assign(record, Object.fromEntries(entries))
}

/** Rename field references inside the table's indexes (in place). */
export function renameIndexColumns(table: Table, oldName: string, newName: string): void {
  if (!oldName) return
  for (const index of table.indexes) for (const col of index.columns) if (col.name === oldName) col.name = newName
}

/**
 * Rename every reference to a field inside a table and its initial data:
 * index columns, comment_before_fields keys, partition columns and row data / comments / expression flags.
 */
export function renameFieldReferences(
  table: Table,
  initialData: InitialData | undefined,
  oldName: string,
  newName: string,
): void {
  if (!oldName || oldName === newName) return
  renameIndexColumns(table, oldName, newName)
  renameRecordKey(table.comment_before_fields, oldName, newName)
  for (const dialect of ALL_SQL_DIALECTS) {
    const config = table.partition?.[dialect]
    if (config?.columns) config.columns = config.columns.map(name => name === oldName ? newName : name)
  }
  for (const row of initialData?.rows ?? []) {
    renameRecordKey(row.data, oldName, newName)
    renameRecordKey(row.field_comments, oldName, newName)
    renameRecordKey(row.expr_fields, oldName, newName)
  }
}