import type { Environment, Migration, VersionSnapshot } from '../core/version/types'
import type { CommonConfig, InitialData, SqlStatements, Table } from './schema'

/**
 * On-disk project document shapes.
 *
 * These types are the single source of truth for the JSON Schema files under packages/core/schema/:
 * scripts/generate-json-schema.mjs derives them from this file. Keep them aligned with what
 * loadWorkspaceDocuments / serialization actually read and write.
 */

/** Root common.json: project-wide configuration without schema_order (stored in current/database.json) */
export type CommonDocument = Omit<CommonConfig, 'schema_order'>

/** current/database.json */
export interface DatabaseDocument {
  schema_order?: string[]
}

/** current/schemas/<schema>/schema.json: original schema name, table ordering and schema-level SQL */
export interface SchemaDocument {
  schema: string
  table_order?: string[]
  pre_sql?: SqlStatements
  post_sql?: SqlStatements
}

/** current/schemas/<schema>/<table>/table.json: same shape as the in-memory Table */
export type TableDocument = Table

/** current/schemas/<schema>/<table>/initial-data.json: normalized inline row structure */
export type InitialDataDocument = InitialData

export type { Environment, Migration, VersionSnapshot }