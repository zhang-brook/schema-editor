import { describe, expect, it } from 'vitest'
import type { Field, Schema } from '../../types/schema'
import { hasCommonFieldNameConflict, orderedCommonUsedFields, tablesUsingCommonField } from './common-fields'

const field = (field_name: string): Field => ({ field_name })

describe('common field rules', () => {
  it('orders common fields by the explicit order then legacy map order', () => {
    const common = {
      common_used_fields: { legacy: field('legacy'), b: field('b'), a: field('a') },
      common_used_field_order: ['a', 'missing', 'b'],
    }
    expect(orderedCommonUsedFields(common).map(item => item.field_name)).toEqual(['a', 'b', 'legacy'])
    expect(orderedCommonUsedFields(null)).toEqual([])
  })

  it('finds only tables that reference the common field', () => {
    const schemas: Schema[] = [
      { schema: 's1', tables: [
        { name: 't1', comment: '', fields: [{ field_name: 'created_at', use_common_used_fields: true }, field('created_at')], indexes: [] },
        { name: 't2', comment: '', fields: [field('created_at')], indexes: [] },
      ] },
    ]
    const refs = tablesUsingCommonField(schemas, 'created_at')
    expect(refs.map(ref => `${ref.schemaName}.${ref.tableName}`)).toEqual(['s1.t1'])
  })

  it('detects conflicts with common definitions and referencing table fields', () => {
    const schemas: Schema[] = [
      { schema: 's1', tables: [
        { name: 't1', comment: '', fields: [{ field_name: 'created_at', use_common_used_fields: true }, field('local_name')], indexes: [] },
      ] },
    ]
    const common = { common_used_fields: { created_at: field('created_at'), updated_at: field('updated_at') } }
    expect(hasCommonFieldNameConflict(common, schemas, 'created_at', 'updated_at')).toBe(true)
    expect(hasCommonFieldNameConflict(common, schemas, 'created_at', 'local_name')).toBe(true)
    expect(hasCommonFieldNameConflict(common, schemas, 'created_at', 'fresh_name')).toBe(false)
    expect(hasCommonFieldNameConflict(null, schemas, 'created_at', 'updated_at')).toBe(false)
  })
})