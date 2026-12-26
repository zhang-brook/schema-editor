import type { CommonConfig, Field, Schema, Table } from '../../types/schema'

export type CommonFieldsSource = Pick<CommonConfig, 'common_used_fields' | 'common_used_field_order'>

export interface CommonFieldTableRef {
  schemaName: string
  tableName: string
  schema: Schema
  table: Table
}

/** Common fields in display order; unlisted legacy fields keep their map order after the listed ones. */
export function orderedCommonUsedFields(common: CommonFieldsSource | null | undefined): Field[] {
  if (!common) return []
  const record = common.common_used_fields
  const keys = [...new Set([...(common.common_used_field_order ?? []), ...Object.keys(record)])]
  return keys.filter(key => Object.hasOwn(record, key)).map(key => record[key]!)
}

/** Tables that reference a common field through a placeholder field. */
export function tablesUsingCommonField(schemas: readonly Schema[], name: string): CommonFieldTableRef[] {
  return schemas.flatMap(schema => schema.tables
    .filter(table => table.fields.some(field => field.use_common_used_fields && field.field_name === name))
    .map(table => ({ schemaName: schema.schema, tableName: table.name, schema, table })))
}

/** A common field cannot be renamed to a name already defined as common or used as a field by any referencing table. */
export function hasCommonFieldNameConflict(
  common: CommonFieldsSource | null | undefined,
  schemas: readonly Schema[],
  oldName: string,
  newName: string,
): boolean {
  if (!common) return false
  if (Object.hasOwn(common.common_used_fields, newName)) return true
  return tablesUsingCommonField(schemas, oldName).some(({ table }) => table.fields.some(field => field.field_name === newName))
}