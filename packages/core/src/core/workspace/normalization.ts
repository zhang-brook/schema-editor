import type { CommonConfig, UnifiedTypeDefinition } from '../../types/schema'
import { DEFAULT_UNIFIED_TYPES } from '../../utils/unified-types'

/** Deep copy of the built-in unified types so editing a project never mutates the shared default list */
export function createDefaultUnifiedTypes(): UnifiedTypeDefinition[] {
  return JSON.parse(JSON.stringify(DEFAULT_UNIFIED_TYPES)) as UnifiedTypeDefinition[]
}

/**
 * Unified types a project is actually resolved against: common.json may omit unified_types
 * (older projects and generated examples), in which case every consumer falls back to the built-in defaults.
 * The returned list is read-only for callers.
 */
export function effectiveUnifiedTypes(common: CommonConfig | null | undefined): UnifiedTypeDefinition[] {
  return Array.isArray(common?.unified_types) && common.unified_types.length > 0 ? common.unified_types : DEFAULT_UNIFIED_TYPES
}

/**
 * View of common.json with the runtime defaults applied, without mutating the input.
 * Use this when reading a project that has not been through `applyCommonDefaults` (validation, ad-hoc tools).
 */
export function withCommonDefaults(common: CommonConfig): CommonConfig {
  const unifiedTypes = effectiveUnifiedTypes(common)
  return unifiedTypes === common.unified_types ? common : { ...common, unified_types: unifiedTypes }
}

/**
 * Apply the runtime defaults in place to a freshly parsed common.json (loading path).
 * The editor, SQL generators and validator all assume these defaults are present.
 */
export function applyCommonDefaults(common: CommonConfig): void {
  if (common.default_config) {
    common.default_config.postgresql ??= { quote_identifiers: true }
    common.default_config.sqlite ??= { quote_identifiers: true }
  }
  if (common.common_used_fields && typeof common.common_used_fields === 'object') {
    for (const field of Object.values(common.common_used_fields)) {
      if (field && field.field_type === '') delete field.field_type
    }
  }
  if (effectiveUnifiedTypes(common) === DEFAULT_UNIFIED_TYPES) common.unified_types = createDefaultUnifiedTypes()
}