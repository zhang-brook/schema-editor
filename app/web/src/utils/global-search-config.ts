import type { CommonConfig, InitialData, Schema } from 'schema-editor-core/types/schema'
import type { ConfigSearchEntry, ConfigSearchTarget } from 'schema-editor-core/core/search/global-search'
import {
  ALL_SQL_DIALECTS,
  getGlobalPostSql,
  getGlobalPreSql,
  getInitialDataPostSql,
  getInitialDataPreSql,
  type SqlDialect,
} from 'schema-editor-core/utils/sql-generator/shared'
import { resolveLogicalDeletePredicate } from 'schema-editor-core/utils/logical-delete'
import { DIALECT_LABELS } from '@/composables/useEnabledDialect'

type Translate = (key: string, params?: Record<string, unknown>) => string

export interface GlobalSearchConfigSource {
  common: CommonConfig
  schemas: readonly Schema[]
  initialDataMap: ReadonlyMap<string, InitialData>
  enabledDialects: readonly SqlDialect[]
  defaultDialect: SqlDialect
  t: Translate
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value : value == null ? '' : String(value)
}

/**
 * Build the searchable configuration catalog (project settings + per-table initial-data options).
 * Labels / option values are localized here; the core search only matches and ranks the entries.
 */
export function buildGlobalSearchConfigEntries(source: GlobalSearchConfigSource): ConfigSearchEntry[] {
  const { common, schemas, initialDataMap, enabledDialects, defaultDialect, t } = source
  const entries: ConfigSearchEntry[] = []
  const notSet = t('globalSearch.configValues.notSet')
  const on = t('globalSearch.configValues.on')
  const off = t('globalSearch.configValues.off')
  const projectTab = (tab: 'project' | 'general' | 'dialect'): ConfigSearchTarget => ({ kind: 'projectConfig', tab })
  const sectionProject = t('settings.subTabs.project')
  const sectionGeneral = t('settings.subTabs.general')
  const sectionDialect = t('settings.subTabs.dialect')

  // ===== Project info =====
  entries.push(
    {
      key: 'project.name',
      label: t('commonConfig.projectName'),
      value: asText(common.project_name) || notSet,
      keywords: 'project_name project name',
      section: sectionProject,
      target: projectTab('project'),
    },
    {
      key: 'project.description',
      label: t('commonConfig.projectDescription'),
      value: asText(common.project_description) || notSet,
      keywords: 'project_description project description',
      section: sectionProject,
      target: projectTab('project'),
    },
  )

  // ===== General: logical delete =====
  const logicalDelete = common.logical_delete ?? {}
  const ldField = asText(logicalDelete.field).trim()
  const ldMode = logicalDelete.mode ?? ''
  const ldModeLabel = ldMode === 'timestamp'
    ? t('logicalDelete.modeTimestamp')
    : ldMode === 'flag'
      ? t('logicalDelete.modeFlag')
      : ldMode === 'custom'
        ? t('logicalDelete.modeCustom')
        : t('logicalDelete.modeAuto')
  const ldStrategy = logicalDelete.mysql_strategy ?? 'functional'
  const ldStrategyLabel = ldStrategy === 'timestamp_union'
    ? t('logicalDelete.timestampUnion')
    : t('logicalDelete.functional')
  const ldPredicate = ldField
    ? resolveLogicalDeletePredicate(ldField, logicalDelete)
    : asText(logicalDelete.predicate)
  entries.push(
    {
      key: 'logicalDelete.enabled',
      label: t('logicalDelete.enabled'),
      value: logicalDelete.enabled === true ? on : off,
      keywords: `logical_delete logical delete enabled ${logicalDelete.enabled === true}`,
      section: sectionGeneral,
      target: projectTab('general'),
    },
    {
      key: 'logicalDelete.field',
      label: t('logicalDelete.field'),
      value: ldField || notSet,
      keywords: `logical_delete logical delete field ${ldField}`,
      section: sectionGeneral,
      target: projectTab('general'),
    },
    {
      key: 'logicalDelete.mode',
      label: t('logicalDelete.mode'),
      value: ldModeLabel,
      keywords: `logical_delete logical delete mode ${ldMode || 'auto'}`,
      section: sectionGeneral,
      target: projectTab('general'),
    },
    {
      key: 'logicalDelete.predicate',
      label: t('logicalDelete.predicate'),
      value: ldPredicate || notSet,
      keywords: `logical_delete logical delete predicate ${asText(logicalDelete.predicate)}`,
      section: sectionGeneral,
      target: projectTab('general'),
    },
    {
      key: 'logicalDelete.mysqlStrategy',
      label: t('logicalDelete.mysqlStrategy'),
      value: ldStrategyLabel,
      keywords: `logical_delete logical delete mysql_strategy ${ldStrategy}`,
      section: sectionGeneral,
      target: projectTab('general'),
    },
  )

  // ===== Dialect & preferences =====
  const enabledList = enabledDialects.length ? enabledDialects : ALL_SQL_DIALECTS
  entries.push(
    {
      key: 'dialect.enabled',
      label: t('globalSearch.configValues.enabledDialects'),
      value: enabledList.map(dialect => DIALECT_LABELS[dialect]).join(', '),
      keywords: `enabled_dialects enabled dialects ${enabledList.join(' ')}`,
      section: sectionDialect,
      target: projectTab('dialect'),
    },
    {
      key: 'dialect.default',
      label: t('dialectConfig.defaultLabel'),
      value: DIALECT_LABELS[defaultDialect],
      keywords: `default_dialect default dialect ${defaultDialect}`,
      section: sectionDialect,
      target: projectTab('dialect'),
    },
  )

  const mysqlTable = common.default_config?.mysql?.table
  entries.push(
    {
      key: 'defaultConfig.mysql.engine',
      label: `MySQL · ${t('commonConfig.engine')}`,
      value: asText(mysqlTable?.mysql_engine) || notSet,
      keywords: `mysql_engine engine ${asText(mysqlTable?.mysql_engine)}`,
      section: sectionDialect,
      target: projectTab('dialect'),
    },
    {
      key: 'defaultConfig.mysql.charset',
      label: `MySQL · ${t('commonConfig.charset')}`,
      value: asText(mysqlTable?.mysql_charset) || notSet,
      keywords: `mysql_charset charset ${asText(mysqlTable?.mysql_charset)}`,
      section: sectionDialect,
      target: projectTab('dialect'),
    },
    {
      key: 'defaultConfig.mysql.collation',
      label: `MySQL · ${t('commonConfig.collation')}`,
      value: asText(mysqlTable?.mysql_collation) || notSet,
      keywords: `mysql_collation collation ${asText(mysqlTable?.mysql_collation)}`,
      section: sectionDialect,
      target: projectTab('dialect'),
    },
  )

  const pgQuote = common.default_config?.postgresql?.quote_identifiers ?? true
  const sqliteQuote = common.default_config?.sqlite?.quote_identifiers ?? true
  entries.push(
    {
      key: 'defaultConfig.postgresql.quoteIdentifiers',
      label: `PostgreSQL · ${t('commonConfig.quoteIdentifiers')}`,
      value: pgQuote ? on : off,
      keywords: `quote_identifiers quote identifiers ${pgQuote}`,
      section: sectionDialect,
      target: projectTab('dialect'),
    },
    {
      key: 'defaultConfig.sqlite.quoteIdentifiers',
      label: `SQLite · ${t('commonConfig.quoteIdentifiers')}`,
      value: sqliteQuote ? on : off,
      keywords: `quote_identifiers quote identifiers ${sqliteQuote}`,
      section: sectionDialect,
      target: projectTab('dialect'),
    },
  )

  const ddlMode = common.default_config?.table_ddl_mode ?? 'drop_and_create'
  const ddlModeLabel = ddlMode === 'create'
    ? t('commonConfig.ddlModeCreate')
    : ddlMode === 'create_if_not_exists'
      ? t('commonConfig.ddlModeCreateIfNotExists')
      : t('commonConfig.ddlModeDropAndCreate')
  entries.push({
    key: 'defaultConfig.tableDdlMode',
    label: t('commonConfig.ddlModeLabel'),
    value: ddlModeLabel,
    keywords: `table_ddl_mode ddl mode ${ddlMode}`,
    section: sectionDialect,
    target: projectTab('dialect'),
  })

  const globalInsertMode = common.initial_data_insert_mode ?? 'insert'
  const globalInsertModeLabel = globalInsertMode === 'ignore'
    ? t('initialData.insertModeIgnoreShort')
    : globalInsertMode === 'overwrite'
      ? t('initialData.insertModeOverwriteShort')
      : t('initialData.insertModeInsertShort')
  entries.push({
    key: 'initialDataOptions.globalInsertMode',
    label: t('commonConfig.initialDataModeLabel'),
    value: globalInsertModeLabel,
    keywords: `initial_data_insert_mode insert mode ${globalInsertMode}`,
    section: sectionDialect,
    target: projectTab('dialect'),
  })

  const typeCase = common.type_case ?? 'keep'
  entries.push({
    key: 'defaultConfig.typeCase',
    label: t('commonConfig.typeCaseLabel'),
    value: t(`commonConfig.typeCaseOptions.${typeCase}`),
    keywords: `type_case type case ${typeCase}`,
    section: sectionDialect,
    target: projectTab('dialect'),
  })

  // Global pre/post SQL (only meaningful when non-empty)
  for (const dialect of ALL_SQL_DIALECTS) {
    const preSql = getGlobalPreSql(common, dialect)
    if (preSql) {
      entries.push({
        key: `global.preSql:${dialect}`,
        label: `${t('commonConfig.prePostSql')} · ${DIALECT_LABELS[dialect]} · ${t('prePostSql.pre')}`,
        value: preSql,
        keywords: `global pre_sql ${dialect} ${t('commonConfig.prePostSql')}`,
        section: sectionDialect,
        target: projectTab('dialect'),
      })
    }
    const postSql = getGlobalPostSql(common, dialect)
    if (postSql) {
      entries.push({
        key: `global.postSql:${dialect}`,
        label: `${t('commonConfig.prePostSql')} · ${DIALECT_LABELS[dialect]} · ${t('prePostSql.post')}`,
        value: postSql,
        keywords: `global post_sql ${dialect} ${t('commonConfig.prePostSql')}`,
        section: sectionDialect,
        target: projectTab('dialect'),
      })
    }
  }

  // ===== Initial data options per table =====
  const tableList = Array.isArray(schemas) ? schemas : []
  for (let schemaIdx = 0; schemaIdx < tableList.length; schemaIdx++) {
    const schema = tableList[schemaIdx]
    if (!schema || typeof schema !== 'object') continue
    const schemaName = asText(schema.schema)
    const tables = Array.isArray(schema.tables) ? schema.tables : []
    for (let tableIdx = 0; tableIdx < tables.length; tableIdx++) {
      const table = tables[tableIdx]
      if (!table || typeof table !== 'object') continue
      const tableName = asText(table.name)
      const data = initialDataMap.get(`${schemaName}/${tableName}`)
      if (!data || typeof data !== 'object') continue
      const section = schemaName ? `${schemaName}.${tableName}` : tableName
      const target: ConfigSearchTarget = { kind: 'table', schemaIdx, tableIdx, tab: 'initial-data' }
      const rows = Array.isArray(data.rows) ? data.rows : []
      entries.push({
        key: `initialData:${schemaIdx}:${tableIdx}`,
        label: t('initialData.title'),
        value: rows.length ? t('initialData.badge', { n: rows.length }) : undefined,
        keywords: `initial_data initial data ${schemaName} ${tableName}`,
        section,
        target,
      })
      if (data.insert_mode) {
        const mode = data.insert_mode
        const modeLabel = mode === 'ignore'
          ? t('initialData.insertModeIgnoreShort')
          : mode === 'overwrite'
            ? t('initialData.insertModeOverwriteShort')
            : t('initialData.insertModeInsertShort')
        entries.push({
          key: `initialData.insertMode:${schemaIdx}:${tableIdx}`,
          label: t('initialData.insertMode'),
          value: modeLabel,
          keywords: `initial_data insert_mode insert mode ${mode}`,
          section,
          target,
        })
      }
      for (const dialect of ALL_SQL_DIALECTS) {
        const preSql = getInitialDataPreSql(data, dialect)
        if (preSql) {
          entries.push({
            key: `initialData.preSql:${schemaIdx}:${tableIdx}:${dialect}`,
            label: `${t('initialData.title')} · ${DIALECT_LABELS[dialect]} · ${t('prePostSql.pre')}`,
            value: preSql,
            keywords: `initial_data initial data pre_sql ${dialect} ${tableName}`,
            section,
            target,
          })
        }
        const postSql = getInitialDataPostSql(data, dialect)
        if (postSql) {
          entries.push({
            key: `initialData.postSql:${schemaIdx}:${tableIdx}:${dialect}`,
            label: `${t('initialData.title')} · ${DIALECT_LABELS[dialect]} · ${t('prePostSql.post')}`,
            value: postSql,
            keywords: `initial_data initial data post_sql ${dialect} ${tableName}`,
            section,
            target,
          })
        }
      }
    }
  }

  return entries
}