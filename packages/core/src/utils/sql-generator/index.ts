/**
 * Unified entry point for the SQL generators.
 *
 * Generators whose signature is identical across dialects (whole-schema DDL, initial-data summary) are registered here,
 * so the store can iterate dialects uniformly instead of duplicating dispatch code for every new dialect.
 *
 * Single-table DDL (generateTableXXX) has inconsistent signatures (PostgreSQL needs schemaName), so it is not part of this registry.
 */

import type { CommonConfig, Schema, InitialData, Index } from '../../types/schema'
import type { SqlDialect } from './shared'
import { generateSchemaMySQL, generateInitialDataAllMySQL } from './mysql'
import { generateSchemaPostgreSQL, generateInitialDataAllPostgreSQL } from './postgresql'
import { generateSchemaSQLite, generateInitialDataAllSQLite } from './sqlite'
import type { SqlDialectSyntax } from './syntax'
import { mysqlSyntax } from './mysql'
import { postgresqlSyntax } from './postgresql'
import { sqliteSyntax } from './sqlite'

/** Set of "whole-schema" generator functions for a single dialect */
export interface DialectGenerators {
  /** Generate the CREATE TABLE SQL for a single schema */
  schema: (schema: Schema, commonConfig: CommonConfig | null) => string
  /** Generate the initial data INSERT summary for all schemas */
  initialData: (
    schemas: Schema[],
    initialDataMap: Map<string, InitialData>,
    commonConfig: CommonConfig | null,
  ) => string
}

/** Dialect → generators map (adding a new dialect only requires one more entry here) */
export const DIALECT_GENERATORS: Record<SqlDialect, DialectGenerators> = {
  mysql: {
    schema: generateSchemaMySQL,
    initialData: generateInitialDataAllMySQL,
  },
  postgresql: {
    schema: generateSchemaPostgreSQL,
    initialData: generateInitialDataAllPostgreSQL,
  },
  sqlite: {
    schema: generateSchemaSQLite,
    initialData: generateInitialDataAllSQLite,
  },
}

/** Dialect → dialect-specific output primitives (same registration pattern as DIALECT_GENERATORS) */
export const DIALECT_SYNTAX: Record<SqlDialect, SqlDialectSyntax> = {
  mysql: mysqlSyntax,
  postgresql: postgresqlSyntax,
  sqlite: sqliteSyntax,
}

/**
 * Resolve the {pre} / {post} placeholders in an index name for the given dialect.
 * Convenience dispatcher over DIALECT_SYNTAX; the dialect rules live in each dialect's implementation.
 */
export function resolveIndexName(index: Index, dialect: SqlDialect, tableName: string): string | undefined {
  return DIALECT_SYNTAX[dialect].resolveIndexName(index, tableName)
}
