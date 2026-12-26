import type { SqlDialect } from 'schema-editor-core/utils/sql-generator/shared'

/** Resolve the default display dialect: the configured dialect when it is enabled, otherwise the first enabled dialect */
export function resolveDisplayDialect(enabled: readonly SqlDialect[], configured?: SqlDialect): SqlDialect {
  if (configured && enabled.includes(configured)) return configured
  return enabled[0] ?? 'mysql'
}
