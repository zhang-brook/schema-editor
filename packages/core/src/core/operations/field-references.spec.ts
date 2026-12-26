import { describe, expect, it } from 'vitest'
import type { InitialData, Table } from '../../types/schema'
import { removeFieldReferences, renameFieldReferences, renameRecordKey } from './field-references'

function table(): Table {
  return {
    name: 'users',
    comment: '',
    fields: [],
    indexes: [
      { type: 'index', columns: [{ name: 'id' }, { name: 'email' }] },
      { type: 'index', columns: [{ name: 'email' }] },
    ],
    comment_before_fields: { id: 'primary', email: 'contact', kept: 'yes' },
    partition: { mysql: { strategy: 'HASH', columns: ['id'] }, postgresql: { columns: ['id', 'email'] } },
  }
}

describe('field reference maintenance', () => {
  it('removes deleted fields from indexes and comment metadata', () => {
    const value = table()
    removeFieldReferences(value, ['email'])
    expect(value.indexes).toEqual([{ type: 'index', columns: [{ name: 'id' }] }])
    expect(value.comment_before_fields).toEqual({ id: 'primary', kept: 'yes' })

    removeFieldReferences(value, ['id', 'kept'])
    expect(value.indexes).toEqual([])
    expect(value.comment_before_fields).toBeUndefined()
  })

  it('renames field references across indexes, comments, partitions and initial rows', () => {
    const value = table()
    const data: InitialData = {
      rows: [{
        data: { id: 1, email: 'a@b.com' },
        field_comments: { email: 'first' },
        expr_fields: { email: true },
      }],
    }
    renameFieldReferences(value, data, 'email', 'contact')
    expect(value.indexes.map(index => index.columns.map(column => column.name))).toEqual([['id', 'contact'], ['contact']])
    expect(value.comment_before_fields).toEqual({ id: 'primary', contact: 'contact', kept: 'yes' })
    expect(value.partition?.postgresql?.columns).toEqual(['id', 'contact'])
    expect(data.rows![0]).toEqual({
      data: { id: 1, contact: 'a@b.com' },
      field_comments: { contact: 'first' },
      expr_fields: { contact: true },
    })
  })

  it('renames record keys in place and drops colliding target keys', () => {
    const record: Record<string, unknown> = { a: 1, b: 2, covered: 3, tail: 4 }
    renameRecordKey(record, 'a', 'covered')
    expect(record).toEqual({ covered: 1, b: 2, tail: 4 })
  })
})