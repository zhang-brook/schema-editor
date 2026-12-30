import { describe, expect, it } from 'vitest'
import type { CommonConfig, InitialData, Schema } from 'schema-editor-core/types/schema'
import { createDefaultCommonConfig } from 'schema-editor-core/core/workspace/workspace-session'
import { buildGlobalSearchConfigEntries } from './global-search-config'

function makeCommon(patch: Partial<CommonConfig> = {}): CommonConfig {
  return { ...createDefaultCommonConfig(), ...patch }
}

const translate = (key: string, params?: Record<string, unknown>) =>
  params && 'n' in params ? `${key}:${params.n}` : key

describe('buildGlobalSearchConfigEntries', () => {
  it('builds project settings entries with localized labels, current values, and targets', () => {
    const common = makeCommon({
      project_name: 'Demo Shop',
      project_description: 'Shop schema',
      default_dialect: 'mysql',
      enabled_dialects: ['mysql', 'postgresql'],
      type_case: 'pascal',
      initial_data_insert_mode: 'ignore',
      default_config: {
        ...createDefaultCommonConfig().default_config,
        table_ddl_mode: 'create_if_not_exists',
        mysql: {
          ...createDefaultCommonConfig().default_config.mysql,
          table: { mysql_engine: 'InnoDB', mysql_charset: 'utf8mb4', mysql_collation: 'utf8mb4_bin' },
          pre_sql: 'SET NAMES utf8mb4',
        },
      },
      logical_delete: { enabled: true, field: 'deleted_at', mode: 'timestamp' },
    })
    const entries = buildGlobalSearchConfigEntries({
      common,
      schemas: [],
      initialDataMap: new Map(),
      enabledDialects: ['mysql', 'postgresql'],
      defaultDialect: 'mysql',
      t: translate,
    })
    const byKey = new Map(entries.map(entry => [entry.key, entry]))

    expect(byKey.get('project.name')).toMatchObject({
      label: 'commonConfig.projectName',
      value: 'Demo Shop',
      target: { kind: 'projectConfig', tab: 'project' },
    })
    expect(byKey.get('dialect.enabled')).toMatchObject({ value: 'MySQL, PostgreSQL' })
    expect(byKey.get('defaultConfig.mysql.engine')).toMatchObject({ label: 'MySQL · commonConfig.engine', value: 'InnoDB' })
    expect(byKey.get('defaultConfig.tableDdlMode')).toMatchObject({ value: 'commonConfig.ddlModeCreateIfNotExists' })
    expect(byKey.get('initialDataOptions.globalInsertMode')).toMatchObject({ value: 'initialData.insertModeIgnoreShort' })
    expect(byKey.get('defaultConfig.typeCase')).toMatchObject({ value: 'commonConfig.typeCaseOptions.pascal' })
    expect(byKey.get('logicalDelete.enabled')).toMatchObject({ value: 'globalSearch.configValues.on', target: { kind: 'projectConfig', tab: 'general' } })
    expect(byKey.get('logicalDelete.predicate')).toMatchObject({ value: 'deleted_at IS NULL' })
    expect(byKey.get('logicalDelete.mysqlStrategy')).toMatchObject({ value: 'logicalDelete.functional' })
    expect(byKey.get('global.preSql:mysql')).toMatchObject({ value: 'SET NAMES utf8mb4' })
  })

  it('builds per-table initial data entries (title, insert mode, pre/post SQL) with table targets', () => {
    const schemas: Schema[] = [
      { schema: 'shop', tables: [{ name: 'users', comment: '', fields: [], indexes: [] }] },
    ]
    const initialData: InitialData = {
      rows: [{ data: { id: 1 } }, { data: { id: 2 } }],
      insert_mode: 'overwrite',
      pre_sql: { mysql: 'SET FOREIGN_KEY_CHECKS=0' },
      post_sql: { postgresql: 'ANALYZE users' },
    }
    const entries = buildGlobalSearchConfigEntries({
      common: makeCommon(),
      schemas,
      initialDataMap: new Map([['shop/users', initialData]]),
      enabledDialects: ['mysql', 'postgresql', 'sqlite'],
      defaultDialect: 'mysql',
      t: translate,
    })
    const byKey = new Map(entries.map(entry => [entry.key, entry]))
    const target = { kind: 'table', schemaIdx: 0, tableIdx: 0, tab: 'initial-data' }

    expect(byKey.get('initialData:0:0')).toMatchObject({
      label: 'initialData.title',
      value: 'initialData.badge:2',
      section: 'shop.users',
      target,
    })
    expect(byKey.get('initialData.insertMode:0:0')).toMatchObject({
      label: 'initialData.insertMode',
      value: 'initialData.insertModeOverwriteShort',
      target,
    })
    expect(byKey.get('initialData.preSql:0:0:mysql')).toMatchObject({
      value: 'SET FOREIGN_KEY_CHECKS=0',
      section: 'shop.users',
      target,
    })
    expect(byKey.get('initialData.postSql:0:0:postgresql')).toMatchObject({
      value: 'ANALYZE users',
      target,
    })
  })
})