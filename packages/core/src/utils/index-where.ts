/**
 * Partial-index predicate resolution (PostgreSQL / SQLite).
 *
 * An index can carry a business predicate in its dialect override (`postgresql.where` / `sqlite.where`,
 * written without the WHERE keyword). When the index is also logical-delete aware (`active_only`), the
 * "not deleted" predicate is appended automatically, so both conditions are combined here into the single
 * WHERE body consumed by the SQL generators and migration DDL. MySQL has no partial indexes → always ''.
 */
import type { CommonConfig, Index, Table } from '../types/schema'
import type { SqlDialect } from './sql-generator/shared'
import { resolveIndexLogicalDelete } from './logical-delete'

/** Raw `where` written on the index's dialect override (trimmed; '' when unset or for MySQL) */
export function resolveIndexOverrideWhere(index: Index, dialect: SqlDialect): string {
  if (dialect === 'mysql') return ''
  const override = dialect === 'postgresql' ? index.postgresql : index.sqlite
  return (override?.where ?? '').trim()
}

/**
 * Combines non-empty predicates with AND. When two or more parts are present each is parenthesized,
 * so an OR inside one predicate can never change how the combined condition groups.
 * A single predicate is returned verbatim (keeps the long-standing logical-delete output unchanged).
 */
export function combineWherePredicates(...parts: string[]): string {
  const valid = parts.map(part => part.trim()).filter(part => part !== '')
  if (valid.length === 0) return ''
  if (valid.length === 1) return valid[0]!
  return valid.map(part => `(${part})`).join(' AND ')
}

/**
 * Effective WHERE body for an index under the given dialect:
 * the explicit `where` predicate (if any) AND the logical-delete predicate (when active_only resolves).
 */
export function resolveIndexWhere(
  index: Index,
  table: Table,
  dialect: SqlDialect,
  commonConfig: CommonConfig | null,
): string {
  if (dialect === 'mysql') return ''
  const explicit = resolveIndexOverrideWhere(index, dialect)
  const logicalDelete = resolveIndexLogicalDelete(index, table, dialect, commonConfig)
  return combineWherePredicates(explicit, logicalDelete?.predicate ?? '')
}