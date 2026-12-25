import commonSchema from '../../../../packages/core/schema/common.schema.json'
import databaseSchema from '../../../../packages/core/schema/database.schema.json'
import schemaSchema from '../../../../packages/core/schema/schema.schema.json'
import tableSchema from '../../../../packages/core/schema/table.schema.json'
import initialDataSchema from '../../../../packages/core/schema/initial-data.schema.json'
import versionSchema from '../../../../packages/core/schema/version.schema.json'
import migrationSchema from '../../../../packages/core/schema/migration.schema.json'
import environmentSchema from '../../../../packages/core/schema/environment.schema.json'
import type { CommandResult } from './validate'

/** Every generated JSON Schema, keyed by the document name accepted on the command line */
const JSON_SCHEMAS: Record<string, Record<string, unknown>> = {
  'common': commonSchema,
  'database': databaseSchema,
  'schema': schemaSchema,
  'table': tableSchema,
  'initial-data': initialDataSchema,
  'version': versionSchema,
  'migration': migrationSchema,
  'environment': environmentSchema,
}

/**
 * Print the JSON Schema contract for one project document (or list all of them).
 * This is the machine-readable source of truth for the on-disk format: agents and editors should read it instead of guessing field names.
 */
export function runSchema(name?: string): CommandResult {
  const names = Object.keys(JSON_SCHEMAS)
  if (name === undefined) {
    const lines = names.map(schemaName => `${schemaName}: ${String(JSON_SCHEMAS[schemaName]!.title ?? '')}`)
    return { exitCode: 0, output: [`Available document schemas (use \`schema-editor schema <name>\` to print one):`, ...lines].join('\n') }
  }
  const schema = JSON_SCHEMAS[name]
  if (!schema) {
    return { exitCode: 1, output: `Unknown schema "${name}". Available: ${names.join(', ')}` }
  }
  return { exitCode: 0, output: JSON.stringify(schema, null, 2) }
}