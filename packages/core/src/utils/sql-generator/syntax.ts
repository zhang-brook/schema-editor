import type { CommonConfig, Index } from '../../types/schema'
import type { SqlDialect } from './shared'

/**
 * Dialect-specific output primitives.
 *
 * Each dialect owns its implementation in its own module (mysql.ts / postgresql.ts / sqlite.ts) and registers it in
 * DIALECT_SYNTAX (index.ts). Shared and dialect-agnostic code receives an implementation (or looks it up in the
 * registry) instead of branching on the dialect name, so adding a dialect means adding a new implementation only.
 */
export interface SqlDialectSyntax {
  /** Which dialect this implementation belongs to (used for data-driven lookups such as `table.partition?.[dialect]`) */
  readonly dialect: SqlDialect
  /** Quote an identifier the way this dialect does (including escaping an embedded quote character) */
  quoteIdent(name: string, commonConfig: CommonConfig | null): string
  /** Wrap text as a complete SQL string literal `'...'`, applying this dialect's escaping rules */
  stringLiteral(text: string): string
  /** Resolve the final index name for this dialect; undefined lets the dialect omit the name (MySQL) */
  resolveIndexName(index: Index, tableName: string): string | undefined
}