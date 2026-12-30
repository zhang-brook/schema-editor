import { describe, expect, it } from 'vitest'
import type { CommonConfig, Table } from '../../types/schema'
import { schemaDirectory, tableDirectory, type ProjectDocuments } from '../workspace/project-documents'
import { INITIAL_DATA_FILE, TABLE_FILE } from '../workspace/layout'
import { validateProject, type ValidationIssue } from './validate-project'

const tableFile = (schema: string, table: string) => `${tableDirectory(schema, table)}/${TABLE_FILE}`
const initialFile = (schema: string, table: string) => `${tableDirectory(schema, table)}/${INITIAL_DATA_FILE}`
const schemaFile = (schema: string) => `${schemaDirectory(schema)}/schema.json`

function baseCommon(): CommonConfig {
  return {
    struct_version: '1.0',
    enabled_dialects: ['mysql', 'postgresql', 'sqlite'],
    default_config: {
      mysql: { database: {}, table: { mysql_engine: 'InnoDB', mysql_charset: 'utf8mb4', mysql_collation: 'utf8mb4_bin' }, pre_sql: 'SELECT 1', post_sql: 'SELECT 2' },
      postgresql: { quote_identifiers: true },
    },
    common_used_fields: {
      created_at: { field_name: 'created_at', unified_type: 'datetime' },
      broken_common: { field_name: 'broken_common' },
    },
    unified_types: [
      {
        name: 'datetime',
        quote_default: false,
        mysql: { type: 'datetime' },
        postgresql: { type: 'timestamp' },
        sqlite: { type: 'text' },
      },
    ],
    schema_order: ['stale'],
  }
}

function baseTable(): Table {
  return {
    name: 'users',
    comment: '系统用户',
    fields: [
      { field_name: 'id', unified_type: 'datetime' },
      { field_name: 'email', field_type: 'varchar', field_length: 255 },
      { field_name: 'created_at', use_common_used_fields: true },
    ],
    indexes: [
      { type: 'unique', name: 'uk_email', columns: [{ name: 'email' }], active_only: true },
      { type: 'index', columns: [{ name: 'email' }, { name: 'created_at' }] },
    ],
  }
}

function fixture(): ProjectDocuments {
  return {
    common: baseCommon(),
    schemas: [{ schema: 'app', tables: [baseTable()] }],
    initialData: new Map([['app/users', { rows: [{ data: { id: 1, email: 'a@b.com' } }] }]]),
  }
}

const codes = (issues: ValidationIssue[]) => issues.map(issue => `${issue.severity}:${issue.code}`)
const find = (issues: ValidationIssue[], code: string, pointer?: string) =>
  issues.filter(issue => issue.code === code && (pointer === undefined || issue.pointer === pointer))

describe('validateProject — valid projects', () => {
  it('reports nothing for a project that follows the structure', () => {
    expect(validateProject(fixture())).toEqual([])
  })

  it('ignores the in-memory schema_order on common.json (it lives in database.json on disk)', () => {
    const project = fixture()
    project.common!.schema_order = ['app']
    expect(validateProject(project)).toEqual([])
  })

  it('accepts a project without common.json only as a missing-document error', () => {
    const project = fixture()
    project.common = null
    const issues = validateProject(project)
    expect(codes(issues)).toContain('error:missing-document')
    expect(find(issues, 'missing-document')[0]!.file).toBe('common.json')
  })

  it('resolves types against built-in default unified types when common.json omits or empties unified_types', () => {
    for (const override of [undefined, []] as const) {
      const project = fixture()
      if (override === undefined) delete project.common!.unified_types
      else project.common!.unified_types = []
      project.common!.common_used_fields = {}
      project.schemas[0]!.tables[0]!.fields = [
        { field_name: 'id', unified_type: 'BigInt' },
        { field_name: 'email', unified_type: 'String' },
      ]
      project.schemas[0]!.tables[0]!.indexes = []
      project.initialData.clear()
      expect(validateProject(project)).toEqual([])
      // Validation must not mutate the caller's project state
      expect(project.common!.unified_types).toEqual(override)
    }
  })
})

describe('validateProject — structural validation', () => {
  it('flags unknown properties on common.json (e.g. removed legacy keys)', () => {
    const project = fixture()
    Object.assign(project.common!, { generate_ai_guide: true })
    const issues = validateProject(project)
    expect(find(issues, 'unknown-property')).toEqual([
      expect.objectContaining({
        severity: 'error',
        code: 'unknown-property',
        file: 'common.json',
        pointer: '/generate_ai_guide',
        message: expect.stringContaining('generate_ai_guide'),
        messageKey: 'validation.unknownPropertyWithAllowed',
        messageParams: expect.objectContaining({ key: 'generate_ai_guide' }),
      }),
    ])
  })

  it('validates the default display dialect enum', () => {
    const project = fixture()
    project.common!.default_dialect = 'postgresql'
    expect(validateProject(project)).toEqual([])
    project.common!.default_dialect = 'oracle' as never
    expect(find(validateProject(project), 'invalid-enum-value')).toEqual([
      expect.objectContaining({ file: 'common.json', pointer: '/default_dialect' }),
    ])
  })

  it('flags missing required properties and type mismatches in table.json', () => {
    const project = fixture()
    delete (project.schemas[0]!.tables[0] as Partial<Table>).comment
    project.schemas[0]!.tables[0]!.fields[0]!.not_null = 'yes' as unknown as boolean
    const issues = validateProject(project)
    expect(find(issues, 'missing-property')).toEqual([
      expect.objectContaining({ file: tableFile('app', 'users'), pointer: '/comment' }),
    ])
    expect(find(issues, 'invalid-type')).toEqual([
      expect.objectContaining({ file: tableFile('app', 'users'), pointer: '/fields/0/not_null', message: 'expected boolean, got string' }),
    ])
  })

  it('checks union types such as boolean | string on field overrides', () => {
    const project = fixture()
    project.schemas[0]!.tables[0]!.fields[1]!.mysql = { field_type: 123 as unknown as string }
    const issues = validateProject(project)
    expect(codes(issues)).toContain('error:invalid-type')
    expect(find(issues, 'invalid-type')[0]!.pointer).toBe('/fields/1/mysql/field_type')
  })

  it('validates initial-data.json structure', () => {
    const project = fixture()
    project.initialData.set('app/users', { rows: 'oops' as never })
    const issues = validateProject(project)
    expect(find(issues, 'invalid-type')).toEqual([
      expect.objectContaining({ file: initialFile('app', 'users'), pointer: '/rows' }),
    ])
  })

  it('flags wrong schema.json shape (table_order entries must be strings)', () => {
    const project = fixture()
    project.schemas[0]!.tables = [{ name: 42 } as unknown as Table]
    const issues = validateProject(project)
    expect(find(issues, 'invalid-type', '/table_order/0')).toEqual([
      expect.objectContaining({ file: schemaFile('app'), pointer: '/table_order/0' }),
    ])
  })

  it('keeps unknown properties of a schema object visible to structural validation', () => {
    const project = fixture()
    Object.assign(project.schemas[0]!, { unexpected: true })
    const issues = validateProject(project)
    expect(find(issues, 'unknown-property')).toEqual([
      expect.objectContaining({ file: schemaFile('app'), pointer: '/unexpected' }),
    ])
  })

  it('does not crash on malformed documents and still reports structural errors', () => {
    const project = fixture()
    const table = project.schemas[0]!.tables[0] as unknown as Record<string, unknown>
    delete table.fields
    delete table.indexes
    const issues = validateProject(project)
    expect(codes(issues)).toEqual(expect.arrayContaining(['error:missing-property']))
    expect(find(issues, 'missing-property').map(issue => issue.pointer).sort()).toEqual(['/fields', '/indexes'])
  })
})

describe('validateProject — names', () => {
  it('rejects empty, invalid and folder-colliding schema / table names', () => {
    const project = fixture()
    project.schemas = [
      { schema: '', tables: [baseTable(), { ...baseTable(), name: 'Users' }] },
      { schema: 'a/b', tables: [baseTable()] },
      { schema: 'con', tables: [] },
    ]
    const issues = validateProject(project)
    expect(find(issues, 'empty-name')).toEqual([
      expect.objectContaining({ file: schemaFile(''), pointer: '/schema' }),
    ])
    expect(find(issues, 'invalid-name').map(issue => issue.file)).toEqual([schemaFile('a/b'), schemaFile('con')])
    expect(find(issues, 'duplicate-name')).toEqual([
      expect.objectContaining({ file: tableFile('', 'Users'), pointer: '/name', message: expect.stringContaining('"users"') }),
    ])
  })

  it('flags duplicate schema names under on-disk identity (case-insensitive)', () => {
    const project = fixture()
    project.schemas.push({ schema: 'APP', tables: [] })
    const issues = validateProject(project)
    expect(find(issues, 'duplicate-name')).toEqual([
      expect.objectContaining({ file: schemaFile('APP'), pointer: '/schema' }),
    ])
  })

  it('flags duplicate and empty field names', () => {
    const project = fixture()
    project.schemas[0]!.tables[0]!.fields = [
      { field_name: 'id', field_type: 'int' },
      { field_name: 'id', field_type: 'int' },
      { field_name: '', field_type: 'int' },
    ]
    const issues = validateProject(project)
    expect(find(issues, 'duplicate-name')).toEqual([
      expect.objectContaining({ file: tableFile('app', 'users'), pointer: '/fields/1/field_name' }),
    ])
    expect(find(issues, 'empty-name')).toEqual([
      expect.objectContaining({ file: tableFile('app', 'users'), pointer: '/fields/2/field_name' }),
    ])
  })
})

describe('validateProject — fields', () => {
  it('requires every enabled dialect to resolve to a non-empty type', () => {
    const project = fixture()
    project.common!.enabled_dialects = ['mysql', 'postgresql']
    project.schemas[0]!.tables[0]!.fields = [
      { field_name: 'id', field_type: 'int' },
      { field_name: 'mystery', unified_type: 'nope' },
    ]
    const issues = validateProject(project)
    expect(find(issues, 'unified-type-unknown')).toEqual([
      expect.objectContaining({ severity: 'warning', file: tableFile('app', 'users'), pointer: '/fields/1/unified_type' }),
    ])
    expect(find(issues, 'field-type-missing')).toEqual([
      expect.objectContaining({
        severity: 'error',
        pointer: '/fields/1',
        message: expect.stringContaining('mysql, postgresql'),
      }),
    ])
  })

  it('reports fields whose common field does not exist, without cascading type errors', () => {
    const project = fixture()
    project.schemas[0]!.tables[0]!.fields = [{ field_name: 'ghost', use_common_used_fields: true }]
    project.schemas[0]!.tables[0]!.indexes = []
    project.initialData.clear()
    const issues = validateProject(project)
    expect(codes(issues)).toEqual(['error:common-field-missing'])
    expect(issues[0]!.pointer).toBe('/fields/0/field_name')
  })

  it('resolves a common field definition instead of the placeholder', () => {
    const project = fixture()
    // The placeholder carries no type of its own; the shared definition is complete
    project.schemas[0]!.tables[0]!.fields = [{ field_name: 'created_at', use_common_used_fields: true }]
    project.schemas[0]!.tables[0]!.indexes = []
    project.initialData.clear()
    expect(validateProject(project)).toEqual([])
  })

  it('reports a common field whose definition has no type for an enabled dialect', () => {
    const project = fixture()
    project.schemas[0]!.tables[0]!.fields = [{ field_name: 'broken_common', use_common_used_fields: true }]
    project.schemas[0]!.tables[0]!.indexes = []
    project.initialData.clear()
    const issues = validateProject(project)
    expect(find(issues, 'field-type-missing')).toEqual([
      expect.objectContaining({ pointer: '/fields/0', message: expect.stringContaining('mysql, postgresql, sqlite') }),
    ])
  })
})

describe('validateProject — indexes', () => {
  it('flags index columns that do not match a field', () => {
    const project = fixture()
    project.schemas[0]!.tables[0]!.indexes = [
      { type: 'index', columns: [{ name: 'email' }, { name: 'missing_col' }] },
      { type: 'index', columns: [{ name: '' }] },
    ]
    const issues = validateProject(project)
    expect(find(issues, 'index-column-missing')).toEqual([
      expect.objectContaining({ pointer: '/indexes/0/columns/1/name', message: expect.stringContaining('missing_col') }),
    ])
    expect(find(issues, 'empty-name')).toEqual([
      expect.objectContaining({ pointer: '/indexes/1/columns/0/name' }),
    ])
  })

  it('warns on unknown index types and active_only on non-unique indexes', () => {
    const project = fixture()
    project.schemas[0]!.tables[0]!.indexes = [
      { type: 'fulltext', columns: [{ name: 'email' }] },
      { type: 'index', active_only: true, columns: [{ name: 'email' }] },
    ]
    const issues = validateProject(project)
    expect(find(issues, 'index-type-unknown')).toEqual([
      expect.objectContaining({ severity: 'warning', pointer: '/indexes/0/type', message: expect.stringContaining('"fulltext"') }),
    ])
    expect(find(issues, 'active-only-not-unique')).toEqual([
      expect.objectContaining({ severity: 'warning', pointer: '/indexes/1/active_only' }),
    ])
  })

  it('accepts active_only on unique indexes and dialect overrides making an index unique', () => {
    const project = fixture()
    project.common!.enabled_dialects = ['mysql']
    project.schemas[0]!.tables[0]!.indexes = [
      { type: 'index', active_only: true, mysql: { type: 'unique' }, columns: [{ name: 'email' }] },
    ]
    expect(validateProject(project)).toEqual([])
  })

  it('accepts postgresql.where / sqlite.where on indexes (partial-index predicates)', () => {
    const project = fixture()
    project.schemas[0]!.tables[0]!.indexes = [
      {
        type: 'unique',
        name: 'uk_email',
        columns: [{ name: 'email' }],
        postgresql: { where: 'email IS NOT NULL' },
        sqlite: { where: 'email IS NOT NULL' },
      },
    ]
    const issues = validateProject(project)
    expect(codes(issues)).not.toContain('error:unknown-property')
    expect(issues).toEqual([])
  })

  it('rejects mysql.where (MySQL has no partial indexes)', () => {
    const project = fixture()
    project.schemas[0]!.tables[0]!.indexes = [
      { type: 'unique', name: 'uk_email', columns: [{ name: 'email' }], mysql: { where: 'email IS NOT NULL' } } as unknown as Table['indexes'][number],
    ]
    const issues = validateProject(project)
    expect(find(issues, 'unknown-property', '/indexes/0/mysql/where')).toHaveLength(1)
  })

  it('warns when where repeats the logical delete field that active_only already appends', () => {
    const project = fixture()
    project.common!.logical_delete = { enabled: true, field: 'deleted_at' }
    project.schemas[0]!.tables[0]!.fields.push({ field_name: 'deleted_at', field_type: 'datetime' })
    project.schemas[0]!.tables[0]!.indexes = [
      {
        type: 'unique',
        name: 'uk_email',
        columns: [{ name: 'email' }],
        active_only: true,
        postgresql: { where: 'email IS NOT NULL AND deleted_at IS NULL' },
        sqlite: { where: 'email IS NOT NULL' },
      },
    ]
    const issues = validateProject(project)
    expect(find(issues, 'where-includes-logical-delete-field')).toEqual([
      expect.objectContaining({
        severity: 'warning',
        pointer: '/indexes/0/postgresql/where',
        message: expect.stringContaining('deleted_at'),
      }),
    ])
  })

  it('warns when custom logical delete mode has no predicate', () => {
    const project = fixture()
    project.common!.logical_delete = { enabled: true, field: 'deleted_at', mode: 'custom' }
    project.schemas[0]!.tables[0]!.fields.push({ field_name: 'deleted_at', field_type: 'datetime' })
    const issues = validateProject(project)
    expect(find(issues, 'logical-delete-custom-predicate-missing')).toEqual([
      expect.objectContaining({ severity: 'warning', pointer: '/logical_delete/predicate' }),
    ])
  })

  it('warns when an explicit predicate conflicts with timestamp / flag mode', () => {
    const project = fixture()
    project.common!.logical_delete = { enabled: true, field: 'deleted_at', mode: 'flag', predicate: 'deleted_at IS NULL' }
    project.schemas[0]!.tables[0]!.fields.push({ field_name: 'deleted_at', field_type: 'datetime' })
    const issues = validateProject(project)
    expect(find(issues, 'logical-delete-predicate-ignored')).toEqual([
      expect.objectContaining({
        severity: 'warning',
        pointer: '/logical_delete/predicate',
        message: expect.stringContaining('deleted_at = 0'),
      }),
    ])
  })

  it('warns when a unique index on a logical-delete table does not check active_only', () => {
    const project = fixture()
    project.common!.enabled_dialects = ['postgresql', 'sqlite']
    project.common!.logical_delete = { enabled: true, field: 'deleted_at', mode: 'timestamp' }
    project.schemas[0]!.tables[0]!.fields.push({ field_name: 'deleted_at', field_type: 'datetime' })
    project.schemas[0]!.tables[0]!.indexes = [
      { type: 'unique', name: 'uk_email', columns: [{ name: 'email' }] },
      { type: 'unique', name: 'uk_id', columns: [{ name: 'id' }], active_only: true },
      {
        type: 'unique',
        name: 'uk_manual',
        columns: [{ name: 'email' }],
        postgresql: { where: 'deleted_at IS NULL' },
        sqlite: { where: 'deleted_at IS NULL' },
      },
      { type: 'index', columns: [{ name: 'email' }] },
    ]
    const issues = validateProject(project)
    expect(find(issues, 'active-only-missing')).toEqual([
      expect.objectContaining({
        severity: 'warning',
        pointer: '/indexes/0/active_only',
        message: expect.stringContaining('deleted_at'),
      }),
    ])
  })

  it('flags duplicate explicit index names in the same table', () => {
    const project = fixture()
    project.schemas[0]!.tables[0]!.indexes = [
      { type: 'index', name: 'idx_a', columns: [{ name: 'email' }] },
      { type: 'unique', name: 'idx_a', columns: [{ name: 'id' }] },
      { type: 'index', use_default_name: true, name: 'idx_a', columns: [{ name: 'id' }] },
    ]
    const issues = validateProject(project)
    expect(find(issues, 'duplicate-name')).toEqual([
      expect.objectContaining({ pointer: '/indexes/1/name', message: expect.stringContaining('idx_a') }),
    ])
  })
})

describe('validateProject — initial data', () => {
  it('warns once per unknown column (INSERT generation ignores these keys)', () => {
    const project = fixture()
    project.initialData.set('app/users', {
      rows: [
        { data: { id: 1, legacy_col: 'x' } },
        { data: { id: 2, legacy_col: 'y' }, is_skip: true },
        { data: { email: 'a@b.com' } },
      ],
    })
    const issues = validateProject(project)
    expect(find(issues, 'initial-data-field-unknown')).toEqual([
      expect.objectContaining({
        severity: 'warning',
        file: initialFile('app', 'users'),
        pointer: '/rows',
        message: expect.stringContaining('legacy_col'),
      }),
    ])
  })

  it('accepts initial data that only uses declared fields', () => {
    const project = fixture()
    project.initialData.set('app/users', { rows: [{ data: { created_at: '2026-01-01 00:00:00' } }], insert_mode: 'ignore' })
    expect(validateProject(project)).toEqual([])
  })
})

describe('validateProject — localization descriptors', () => {
  it('attaches a message key and interpolation params to semantic issues', () => {
    const project = fixture()
    project.common!.enabled_dialects = ['postgresql', 'sqlite']
    project.common!.logical_delete = { enabled: true, field: 'deleted_at', mode: 'timestamp' }
    project.schemas[0]!.tables[0]!.fields.push({ field_name: 'deleted_at', field_type: 'datetime' })
    project.schemas[0]!.tables[0]!.indexes = [
      { type: 'unique', name: 'uk_email', columns: [{ name: 'email' }] },
      { type: 'index', name: 'idx_missing', columns: [{ name: 'ghost' }] },
    ]
    const issues = validateProject(project)
    expect(find(issues, 'active-only-missing')[0]).toMatchObject({
      messageKey: 'validation.activeOnlyMissing',
      messageParams: { field: 'deleted_at', dialects: 'postgresql, sqlite' },
    })
    expect(find(issues, 'index-column-missing')[0]).toMatchObject({
      messageKey: 'validation.indexColumnMissing',
      messageParams: { column: 'ghost', table: 'users' },
    })
  })

  it('picks the table-level empty / collision name variants', () => {
    const project = fixture()
    project.schemas[0]!.tables.push({ ...baseTable(), name: '' })
    project.schemas[0]!.tables.push({ ...baseTable(), name: 'Users' })
    const issues = validateProject(project)
    expect(find(issues, 'empty-name').map(issue => issue.messageKey)).toContain('validation.emptyNameTable')
    expect(find(issues, 'duplicate-name').map(issue => issue.messageKey)).toContain('validation.tableNameCollision')
  })
})