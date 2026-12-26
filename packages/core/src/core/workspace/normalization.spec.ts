import { describe, expect, it } from 'vitest'
import type { CommonConfig } from '../../types/schema'
import { DEFAULT_UNIFIED_TYPES } from '../../utils/unified-types'
import { applyCommonDefaults, createDefaultUnifiedTypes, effectiveUnifiedTypes, withCommonDefaults } from './normalization'

function rawCommon(): CommonConfig {
  return {
    struct_version: '1.0',
    default_config: {
      mysql: {
        database: {},
        table: { mysql_engine: 'InnoDB', mysql_charset: 'utf8mb4', mysql_collation: 'utf8mb4_0900_ai_ci' },
      },
    } as CommonConfig['default_config'],
    common_used_fields: {
      id: { field_name: 'id', field_type: '' },
      code: { field_name: 'code', field_type: 'varchar' },
    },
  }
}

describe('project normalization', () => {
  it('falls back to the built-in unified types when common.json omits or empties them', () => {
    expect(effectiveUnifiedTypes(rawCommon())).toBe(DEFAULT_UNIFIED_TYPES)
    expect(effectiveUnifiedTypes({ ...rawCommon(), unified_types: [] })).toBe(DEFAULT_UNIFIED_TYPES)
    const custom = { name: 'custom', quote_default: false, mysql: { type: 'INT' }, postgresql: { type: 'INT' }, sqlite: { type: 'INTEGER' } }
    expect(effectiveUnifiedTypes({ ...rawCommon(), unified_types: [custom] })).toEqual([custom])
  })

  it('withCommonDefaults layers the fallback on a view without mutating the input', () => {
    const common = rawCommon()
    const view = withCommonDefaults(common)
    expect(view.unified_types).toBe(DEFAULT_UNIFIED_TYPES)
    expect(common.unified_types).toBeUndefined()

    const configured = { ...rawCommon(), unified_types: createDefaultUnifiedTypes().slice(0, 2) }
    expect(withCommonDefaults(configured)).toBe(configured)
  })

  it('applyCommonDefaults fills config defaults and strips empty common field types in place', () => {
    const common = rawCommon()
    applyCommonDefaults(common)
    expect(common.default_config.postgresql).toEqual({ quote_identifiers: true })
    expect(common.default_config.sqlite).toEqual({ quote_identifiers: true })
    expect(common.common_used_fields.id!.field_type).toBeUndefined()
    expect(common.common_used_fields.code!.field_type).toBe('varchar')
    expect(common.unified_types).toEqual(DEFAULT_UNIFIED_TYPES)
    expect(common.unified_types).not.toBe(DEFAULT_UNIFIED_TYPES)
  })

  it('keeps configured unified types untouched when applying defaults', () => {
    const custom = { name: 'custom', quote_default: false, mysql: { type: 'INT' }, postgresql: { type: 'INT' }, sqlite: { type: 'INTEGER' } }
    const common = { ...rawCommon(), unified_types: [custom] }
    applyCommonDefaults(common)
    expect(common.unified_types).toEqual([custom])
  })
})