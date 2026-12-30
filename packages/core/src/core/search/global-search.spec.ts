import { describe, expect, it } from 'vitest'
import type { CommonConfig, Schema } from '../../types/schema'
import { createDefaultCommonConfig } from '../workspace/workspace-session'
import { searchProject, tokenizeSearchQuery, type GlobalSearchHit } from './global-search'
import type { ConfigSearchEntry, GlobalSearchSource } from './global-search'

function makeCommon(patch: Partial<CommonConfig> = {}): CommonConfig {
  return { ...createDefaultCommonConfig(), ...patch }
}

function makeSchemas(): Schema[] {
  return [
    {
      schema: 'shop',
      tables: [
        {
          name: 'users',
          comment: '用户表',
          comment_before_table: 'Table for registered users',
          fields: [
            { field_name: 'id', field_type: 'bigint', comment: '主键 ID' },
            { field_name: 'email', unified_type: 'email', comment: 'Contact email address' },
            { field_name: 'created_at', use_common_used_fields: true, comment: '' },
          ],
          indexes: [
            {
              name: '{pre}uk_email{post}',
              type: 'unique',
              columns: [{ name: 'email' }],
              comment: '唯一邮箱索引',
            },
            {
              type: 'index',
              columns: [{ name: 'created_at', sort_order: 'DESC' }],
              comment: 'creation time lookup',
            },
          ],
        },
        {
          name: 'orders',
          comment: 'Order records',
          fields: [
            { field_name: 'order_no', field_type: 'varchar', comment: '订单编号' },
          ],
          indexes: [],
        },
      ],
    },
  ]
}

function ids(hits: GlobalSearchHit[]): string[] {
  return hits.map(hit => hit.id)
}

describe('tokenizeSearchQuery', () => {
  it('splits on whitespace, lowercases, and deduplicates', () => {
    expect(tokenizeSearchQuery('  User   NAME  user ')).toEqual(['user', 'name'])
    expect(tokenizeSearchQuery('   ')).toEqual([])
  })
})

describe('searchProject', () => {
  it('returns no hits for an empty query', () => {
    expect(searchProject({ common: makeCommon(), schemas: makeSchemas() }, '   ')).toEqual({ hits: [], total: 0 })
  })

  it('matches schema names case-insensitively', () => {
    const response = searchProject({ common: makeCommon(), schemas: makeSchemas() }, 'SHOP')
    expect(response.hits).toHaveLength(1)
    expect(response.hits[0]).toMatchObject({
      kind: 'schema',
      name: 'shop',
      schemaIdx: 0,
      schemaName: 'shop',
      matchedField: 'name',
      score: 100,
    })
  })

  it('searches table names and comments', () => {
    const byName = searchProject({ common: makeCommon(), schemas: makeSchemas() }, 'orders')
    expect(byName.hits[0]).toMatchObject({
      kind: 'table',
      name: 'orders',
      path: 'shop',
      schemaIdx: 0,
      tableIdx: 1,
      tableName: 'orders',
      matchedField: 'name',
    })

    const byComment = searchProject({ common: makeCommon(), schemas: makeSchemas() }, '用户表')
    expect(byComment.hits[0]).toMatchObject({ kind: 'table', name: 'users', comment: '用户表', matchedField: 'comment' })

    const byBeforeComment = searchProject({ common: makeCommon(), schemas: makeSchemas() }, 'registered')
    expect(ids(byBeforeComment.hits)).toContain('table:0:0')
    expect(byBeforeComment.hits.find(hit => hit.id === 'table:0:0')?.matchedField).toBe('extra')
  })

  it('searches fields by name, comment, resolved common field data, and type', () => {
    const common = makeCommon({
      common_used_fields: {
        created_at: { field_name: 'created_at', unified_type: 'datetime', comment: '创建时间' },
      },
    })
    const schemas = makeSchemas()

    const byName = searchProject({ common, schemas }, 'order_no')
    expect(byName.hits[0]).toMatchObject({
      kind: 'field',
      name: 'order_no',
      path: 'shop.orders',
      schemaIdx: 0,
      tableIdx: 1,
      fieldIdx: 0,
      fieldName: 'order_no',
      detail: 'varchar',
      comment: '订单编号',
      matchedField: 'name',
    })

    const byComment = searchProject({ common, schemas }, 'email address')
    expect(byComment.hits[0]).toMatchObject({ kind: 'field', name: 'email', matchedField: 'comment' })

    const byCommonComment = searchProject({ common, schemas }, '创建时间')
    expect(byCommonComment.hits[0]).toMatchObject({
      kind: 'field',
      name: 'created_at',
      fieldName: 'created_at',
      comment: '创建时间',
      detail: 'datetime',
      matchedField: 'comment',
    })

    const byType = searchProject({ common, schemas }, 'varchar')
    expect(byType.hits[0]).toMatchObject({
      id: 'field:0:1:0',
      kind: 'field',
      name: 'order_no',
      detail: 'varchar',
      matchedField: 'detail',
    })
  })

  it('searches indexes by core name, comment, and columns', () => {
    const byName = searchProject({ common: makeCommon(), schemas: makeSchemas() }, 'uk_email')
    expect(byName.hits[0]).toMatchObject({
      kind: 'index',
      name: 'uk_email',
      path: 'shop.users',
      indexIdx: 0,
      indexName: 'uk_email',
      detail: 'email',
      comment: '唯一邮箱索引',
      matchedField: 'name',
    })

    const byComment = searchProject({ common: makeCommon(), schemas: makeSchemas() }, '唯一邮箱')
    expect(byComment.hits[0]).toMatchObject({ kind: 'index', indexIdx: 0, matchedField: 'comment' })

    const byColumns = searchProject({ common: makeCommon(), schemas: makeSchemas() }, 'created_at desc')
    expect(byColumns.hits[0]).toMatchObject({ kind: 'index', indexIdx: 1, detail: 'created_at DESC', matchedField: 'detail' })
  })

  it('searches common used fields and unified types', () => {
    const common = makeCommon({
      common_used_fields: {
        tenant_id: { field_name: 'tenant_id', field_type: 'bigint', comment: '租户标识' },
      },
      unified_types: [
        {
          name: 'email',
          description: 'Email address type',
          mysql: { type: 'varchar', length: 255 },
          postgresql: { type: 'varchar', length: 255 },
        },
        {
          name: 'datetime',
          description: 'Date and time',
          mysql: { type: 'datetime' },
          postgresql: { type: 'timestamp' },
        },
      ],
    })
    const schemas = makeSchemas()

    const byCommonField = searchProject({ common, schemas }, 'tenant')
    expect(byCommonField.hits.find(hit => hit.kind === 'commonField')).toMatchObject({
      kind: 'commonField',
      name: 'tenant_id',
      fieldName: 'tenant_id',
      comment: '租户标识',
      detail: 'bigint',
      matchedField: 'name',
    })

    const byUnifiedDescription = searchProject({ common, schemas }, 'email address type')
    expect(byUnifiedDescription.hits.find(hit => hit.kind === 'unifiedType')).toMatchObject({
      kind: 'unifiedType',
      name: 'email',
      typeName: 'email',
      comment: 'Email address type',
      matchedField: 'comment',
    })

    const byUnifiedDialect = searchProject({ common, schemas }, 'timestamp')
    expect(byUnifiedDialect.hits.find(hit => hit.kind === 'unifiedType')?.typeName).toBe('datetime')
  })

  it('requires all whitespace-separated terms to match (AND semantics)', () => {
    // Terms may be satisfied across different fields of the same entry (name + comment)
    const combined = searchProject({ common: makeCommon(), schemas: makeSchemas() }, 'order_no 订单')
    expect(combined.hits.find(hit => hit.id === 'field:0:1:0')).toBeDefined()

    // The table path is not part of a field's searchable text, so "users" does not match its fields
    const response = searchProject({ common: makeCommon(), schemas: makeSchemas() }, 'email users')
    expect(response.hits.find(hit => hit.id === 'field:0:0:1')).toBeUndefined()
  })

  it('ranks exact and name matches before comment and detail matches', () => {
    const common = makeCommon({
      unified_types: [{ name: 'email', mysql: { type: 'varchar' }, postgresql: { type: 'varchar' } }],
    })
    const response = searchProject({ common, schemas: makeSchemas() }, 'email')
    const order = ids(response.hits)
    const unified = order.indexOf('unified-type:email')
    const field = order.indexOf('field:0:0:1')
    const index = order.indexOf('index:0:0:0')
    expect(unified).toBeGreaterThanOrEqual(0)
    expect(field).toBeGreaterThanOrEqual(0)
    // Exact name hits come before matches found only in comments / columns
    expect(index).toBeGreaterThan(field)
    expect(response.hits[0]?.score).toBe(100)
  })

  it('applies the limit while reporting the total count', () => {
    const response = searchProject({ common: makeCommon(), schemas: makeSchemas() }, 'e', { limit: 2 })
    expect(response.hits).toHaveLength(2)
    expect(response.total).toBeGreaterThan(2)
  })

  it('searches initial data cells, field comments, and row comments', () => {
    const initialData = new Map([
      [
        'shop/users',
        {
          insert_mode: 'ignore' as const,
          rows: [
            {
              data: { id: 1, email: 'alice@example.com', profile: { city: 'Wuhan' } },
              row_comment: 'VIP seed user',
              field_comments: { email: 'primary contact' },
            },
            {
              data: { id: 2, email: 'bob@test.com' },
              row_comment: '',
              is_skip: true,
            },
          ],
        },
      ],
    ])
    const source: GlobalSearchSource = { common: makeCommon(), schemas: makeSchemas(), initialData }

    const byValue = searchProject(source, 'alice')
    expect(byValue.hits[0]).toMatchObject({
      kind: 'initialDataRow',
      schemaIdx: 0,
      tableIdx: 0,
      schemaName: 'shop',
      tableName: 'users',
      rowIdx: 0,
      path: 'shop.users',
      matchedField: 'detail',
    })
    expect(byValue.hits[0]?.comment).toContain('email=alice@example.com')

    expect(searchProject(source, 'VIP').hits[0]).toMatchObject({
      kind: 'initialDataRow',
      rowIdx: 0,
      name: 'VIP seed user',
      rowComment: 'VIP seed user',
      matchedField: 'name',
    })
    expect(searchProject(source, 'primary contact').hits[0]).toMatchObject({
      kind: 'initialDataRow',
      rowIdx: 0,
      matchedField: 'comment',
    })
    expect(searchProject(source, 'Wuhan').hits[0]).toMatchObject({ kind: 'initialDataRow', rowIdx: 0 })
    expect(searchProject(source, 'bob').hits[0]).toMatchObject({ kind: 'initialDataRow', rowIdx: 1 })
    // Field names in initial-data cells are not treated as searchable text on their own
    expect(searchProject(source, 'email').hits.some(hit => hit.kind === 'initialDataRow')).toBe(false)
  })

  it('searches configuration entries and preserves their navigation target', () => {
    const configEntries: ConfigSearchEntry[] = [
      {
        key: 'defaultConfig.typeCase',
        label: 'Field Type Case',
        value: 'PascalCase',
        section: 'Dialect & Preferences',
        keywords: 'type_case pascal',
        target: { kind: 'projectConfig', tab: 'dialect' },
      },
      {
        key: 'initialData.insertMode:0:0',
        label: 'Insert mode',
        value: 'Ignore duplicates',
        section: 'shop.users',
        keywords: 'insert_mode ignore',
        target: { kind: 'table', schemaIdx: 0, tableIdx: 0, tab: 'initial-data' },
      },
    ]
    const source: GlobalSearchSource = { common: makeCommon(), schemas: makeSchemas(), configEntries }

    const byValue = searchProject(source, 'pascal')
    expect(byValue.hits[0]).toMatchObject({
      kind: 'config',
      configKey: 'defaultConfig.typeCase',
      name: 'Field Type Case',
      path: 'Dialect & Preferences',
      comment: 'PascalCase',
      matchedField: 'comment',
      target: { kind: 'projectConfig', tab: 'dialect' },
    })
    const byLabel = searchProject(source, 'insert mode')
    expect(byLabel.hits[0]).toMatchObject({
      kind: 'config',
      configKey: 'initialData.insertMode:0:0',
      matchedField: 'name',
      target: { kind: 'table', schemaIdx: 0, tableIdx: 0, tab: 'initial-data' },
    })
    const byKeyword = searchProject(source, 'insert_mode')
    expect(byKeyword.hits[0]).toMatchObject({ kind: 'config', matchedField: 'extra' })
  })

  it('searches table/schema SQL, table options, field extras, resolved index names, and unified type mappings', () => {
    const common = makeCommon({
      default_dialect: 'postgresql',
      common_used_fields: {
        created_at: {
          field_name: 'created_at',
          unified_type: 'datetime',
          comment: '创建时间',
          comment_options: [{ label: 'audit', value: 'now' }],
          default: 'CURRENT_TIMESTAMP',
        },
      },
      unified_types: [
        {
          name: 'datetime',
          description: 'Date and time',
          mysql: { type: 'datetime' },
          postgresql: { type: 'timestamp', length: 6 },
        },
      ],
    })
    const schemas: Schema[] = [
      {
        schema: 'app',
        pre_sql: { mysql: 'SET SESSION sql_mode="STRICT_ALL_TABLES"' },
        tables: [
          {
            name: 'items',
            comment: 'Items table',
            mysql: { mysql_engine: 'InnoDB', mysql_charset: 'utf8mb4', mysql_collation: 'utf8mb4_bin' },
            partition: { mysql: { strategy: 'RANGE', columns: ['created_at'] } },
            pre_sql: { postgresql: 'CREATE EXTENSION citext' },
            post_sql: { mysql: 'ANALYZE TABLE items' },
            fields: [
              {
                field_name: 'status',
                field_type: 'tinyint',
                default: 0,
                comment: '状态',
                comment_options: [{ label: 'enabled', value: '1', mysql: '2' }],
                on_update_current_timestamp: true,
                postgresql: { field_type: 'smallint', default: '0' },
              },
            ],
            indexes: [
              { type: 'unique', use_default_name: true, columns: [{ name: 'status' }], comment: 'Status key' },
              {
                type: 'index',
                name: 'idx_explicit',
                columns: [{ name: 'status', postgresql: { sort_order: 'DESC' } }],
                active_only: true,
                logical_delete: { field: 'deleted_at', mode: 'timestamp' },
                postgresql: { where: 'deleted_at IS NULL' },
              },
            ],
          },
        ],
      },
    ]
    const source: GlobalSearchSource = { common, schemas }

    // schema pre SQL -> schema hit with SQL preview in detail
    expect(searchProject(source, 'STRICT_ALL_TABLES').hits[0]).toMatchObject({
      kind: 'schema',
      name: 'app',
      matchedField: 'extra',
    })
    expect(searchProject(source, 'STRICT_ALL_TABLES').hits[0]?.detail).toContain('STRICT_ALL_TABLES')

    // table MySQL options / partition / SQL
    for (const query of ['InnoDB', 'RANGE', 'citext', 'ANALYZE']) {
      const hit = searchProject(source, query).hits.find(item => item.kind === 'table')
      expect(hit, query).toMatchObject({ kind: 'table', name: 'items', matchedField: 'extra' })
      expect(hit?.detail).toBeTruthy()
    }

    // field extras: comment options, defaults, timestamp, dialect override, options values
    expect(searchProject(source, 'enabled').hits[0]).toMatchObject({ kind: 'field', name: 'status', matchedField: 'extra' })
    expect(searchProject(source, 'CURRENT_TIMESTAMP').hits[0]).toMatchObject({ kind: 'field', name: 'status', matchedField: 'extra' })
    expect(searchProject(source, 'smallint').hits[0]).toMatchObject({ kind: 'field', name: 'status', matchedField: 'extra' })

    // common field extras
    expect(searchProject(source, 'audit').hits.find(hit => hit.kind === 'commonField')).toMatchObject({
      kind: 'commonField',
      name: 'created_at',
      matchedField: 'extra',
    })
    expect(searchProject(source, 'CURRENT_TIMESTAMP').hits.some(hit => hit.kind === 'commonField')).toBe(true)

    // unified type mapping detail
    const mapping = searchProject(source, 'timestamp(6)').hits.find(hit => hit.kind === 'unifiedType')
    expect(mapping).toMatchObject({ kind: 'unifiedType', name: 'datetime', matchedField: 'detail' })
    expect(mapping?.detail).toContain('postgresql: timestamp(6)')

    // index resolved default names: default dialect postgresql gives uk__items__status; sqlite name is searchable via extra
    const byResolvedName = searchProject(source, 'uk__items__status')
    expect(byResolvedName.hits[0]).toMatchObject({ kind: 'index', indexIdx: 0, name: 'uk__items__status', matchedField: 'name' })
    const byAltName = searchProject(source, 'uk_status')
    expect(byAltName.hits.find(hit => hit.kind === 'index' && hit.indexIdx === 0)).toMatchObject({ matchedField: 'extra' })

    // index type / logical delete overrides
    const uniqueHit = searchProject(source, 'unique').hits.find(hit => hit.kind === 'index' && hit.indexIdx === 0)
    expect(uniqueHit).toMatchObject({ matchedField: 'extra' })
    expect(searchProject(source, 'unique').hits.some(hit => hit.kind === 'index' && hit.indexIdx === 1)).toBe(false)
    const predicateHit = searchProject(source, 'deleted_at IS NULL').hits.find(hit => hit.kind === 'index' && hit.indexIdx === 1)
    expect(predicateHit).toMatchObject({ matchedField: 'extra' })
  })

  it('tolerates missing common config and malformed containers', () => {
    const schemas = [
      { schema: 'empty', tables: [] },
      { schema: 'legacy' } as unknown as Schema,
    ]
    const response = searchProject({ schemas }, 'legacy')
    expect(response.hits[0]).toMatchObject({ kind: 'schema', name: 'legacy' })
  })
})