import { dialectMeta, type SqlFamily } from '@db/database';
import type { DatabaseDialect, TableSchema } from '../../types';
import { buildInsertSql, type InsertFieldState } from '../insertRow';
import * as mysqlIndexes from './mysql/indexDdl';
import * as mysqlRoutines from './mysql/routineDdl';
import * as mysqlTables from './mysql/tableDdl';
import * as mysqlViews from './mysql/viewDdl';
import * as postgresAccess from './postgres/accessDdl';
import * as postgresIndexes from './postgres/indexDdl';
import * as rowSecurityViews from './postgres/rowSecurityViewDdl';
import * as postgresRoutines from './postgres/routineDdl';
import * as postgresTables from './postgres/tableDdl';
import * as postgresViews from './postgres/viewDdl';
import * as sqlServerIndexes from './sqlserver/indexDdl';
import * as sqlServerRoutines from './sqlserver/routineDdl';
import * as sqlServerTables from './sqlserver/tableDdl';
import { buildSqlServerInsertSql } from './sqlserver/rowDml';
import * as sqlServerViews from './sqlserver/viewDdl';
import * as supabasePlatform from './supabase/platformDdl';
import type { AccessDdl, ObjectDdl, PlatformDdl } from './types';

export interface TableDdl {
  buildAddColumnSql: typeof postgresTables.buildAddColumnSql;
  buildAlterColumnSql: typeof postgresTables.buildAlterColumnSql;
  buildCreateTableSql: typeof postgresTables.buildCreateTableSql;
  buildDropColumnSql: typeof postgresTables.buildDropColumnSql;
  buildDropTableSql: typeof postgresTables.buildDropTableSql;
  buildTruncateTableSql: typeof postgresTables.buildTruncateTableSql;
  buildTableDdlPreview: typeof postgresTables.buildTableDdlPreview;
}

const POSTGRES_TABLES: TableDdl = {
  buildAddColumnSql: postgresTables.buildAddColumnSql,
  buildAlterColumnSql: postgresTables.buildAlterColumnSql,
  buildCreateTableSql: postgresTables.buildCreateTableSql,
  buildDropColumnSql: postgresTables.buildDropColumnSql,
  buildDropTableSql: postgresTables.buildDropTableSql,
  buildTruncateTableSql: postgresTables.buildTruncateTableSql,
  buildTableDdlPreview: postgresTables.buildTableDdlPreview,
};

const POSTGRES: ObjectDdl = {
  emptyIndexDraft: postgresIndexes.emptyIndexDraft,
  indexDraftFrom: postgresIndexes.indexDraftFrom,
  suggestIndexName: postgresIndexes.suggestIndexName,
  validateIndex: postgresIndexes.validateIndex,
  createIndex: postgresIndexes.createIndex,
  planIndexChange: postgresIndexes.planIndexChange,
  dropIndex: postgresIndexes.dropIndex,
  emptyRoutineDraft: postgresRoutines.emptyRoutineDraft,
  routineDraftFrom: postgresRoutines.routineDraftFrom,
  validateRoutine: postgresRoutines.validateRoutine,
  createRoutine: postgresRoutines.createRoutine,
  planRoutineChange: postgresRoutines.planRoutineChange,
  dropRoutine: postgresRoutines.dropRoutine,
  emptyViewDraft: postgresViews.emptyViewDraft,
  viewDraftFrom: postgresViews.viewDraftFrom,
  validateView: postgresViews.validateView,
  createView: postgresViews.createView,
  copyView: postgresViews.copyView,
  planViewChange: postgresViews.planViewChange,
  dropView: postgresViews.dropView,
};

const POSTGRES_ROW_SECURITY: ObjectDdl = {
  ...POSTGRES,
  emptyViewDraft: rowSecurityViews.emptyViewDraft,
  createView: rowSecurityViews.createView,
  copyView: rowSecurityViews.copyView,
  planViewChange: rowSecurityViews.planViewChange,
};

const MYSQL_TABLES: TableDdl = {
  buildAddColumnSql: mysqlTables.buildAddColumnSql,
  buildAlterColumnSql: mysqlTables.buildAlterColumnSql,
  buildCreateTableSql: mysqlTables.buildCreateTableSql,
  buildDropColumnSql: mysqlTables.buildDropColumnSql,
  buildDropTableSql: mysqlTables.buildDropTableSql,
  buildTruncateTableSql: mysqlTables.buildTruncateTableSql,
  buildTableDdlPreview: mysqlTables.buildTableDdlPreview,
};

const MYSQL: ObjectDdl = {
  emptyIndexDraft: mysqlIndexes.emptyIndexDraft,
  indexDraftFrom: mysqlIndexes.indexDraftFrom,
  suggestIndexName: mysqlIndexes.suggestIndexName,
  validateIndex: mysqlIndexes.validateIndex,
  createIndex: mysqlIndexes.createIndex,
  planIndexChange: mysqlIndexes.planIndexChange,
  dropIndex: mysqlIndexes.dropIndex,
  emptyRoutineDraft: mysqlRoutines.emptyRoutineDraft,
  routineDraftFrom: mysqlRoutines.routineDraftFrom,
  validateRoutine: mysqlRoutines.validateRoutine,
  createRoutine: mysqlRoutines.createRoutine,
  planRoutineChange: mysqlRoutines.planRoutineChange,
  dropRoutine: mysqlRoutines.dropRoutine,
  emptyViewDraft: mysqlViews.emptyViewDraft,
  viewDraftFrom: mysqlViews.viewDraftFrom,
  validateView: mysqlViews.validateView,
  createView: mysqlViews.createView,
  copyView: (view, t) => mysqlViews.createView(mysqlViews.viewDraftFrom(view), t),
  planViewChange: mysqlViews.planViewChange,
  dropView: mysqlViews.dropView,
};

const SQLSERVER_TABLES: TableDdl = {
  buildAddColumnSql: sqlServerTables.buildAddColumnSql,
  buildAlterColumnSql: sqlServerTables.buildAlterColumnSql,
  buildCreateTableSql: sqlServerTables.buildCreateTableSql,
  buildDropColumnSql: sqlServerTables.buildDropColumnSql,
  buildDropTableSql: sqlServerTables.buildDropTableSql,
  buildTruncateTableSql: sqlServerTables.buildTruncateTableSql,
  buildTableDdlPreview: sqlServerTables.buildTableDdlPreview,
};

const SQLSERVER: ObjectDdl = {
  emptyIndexDraft: sqlServerIndexes.emptyIndexDraft,
  indexDraftFrom: sqlServerIndexes.indexDraftFrom,
  suggestIndexName: sqlServerIndexes.suggestIndexName,
  validateIndex: sqlServerIndexes.validateIndex,
  createIndex: sqlServerIndexes.createIndex,
  planIndexChange: sqlServerIndexes.planIndexChange,
  dropIndex: sqlServerIndexes.dropIndex,
  emptyRoutineDraft: sqlServerRoutines.emptyRoutineDraft,
  routineDraftFrom: sqlServerRoutines.routineDraftFrom,
  validateRoutine: sqlServerRoutines.validateRoutine,
  createRoutine: sqlServerRoutines.createRoutine,
  planRoutineChange: sqlServerRoutines.planRoutineChange,
  dropRoutine: sqlServerRoutines.dropRoutine,
  emptyViewDraft: sqlServerViews.emptyViewDraft,
  viewDraftFrom: sqlServerViews.viewDraftFrom,
  validateView: sqlServerViews.validateView,
  createView: sqlServerViews.createView,
  copyView: (view, t) => sqlServerViews.createView(sqlServerViews.viewDraftFrom(view), t),
  planViewChange: sqlServerViews.planViewChange,
  dropView: sqlServerViews.dropView,
};

const OBJECT_DDL: Record<SqlFamily, ObjectDdl> = {
  PostgreSQL: POSTGRES,
  MySQL: MYSQL,
  SQLServer: SQLSERVER,
};

const ROW_SECURITY_OBJECT_DDL: Partial<Record<SqlFamily, ObjectDdl>> = {
  PostgreSQL: POSTGRES_ROW_SECURITY,
};

const TABLE_DDL: Record<SqlFamily, TableDdl> = {
  PostgreSQL: POSTGRES_TABLES,
  MySQL: MYSQL_TABLES,
  SQLServer: SQLSERVER_TABLES,
};

const ACCESS_DDL: Partial<Record<SqlFamily, AccessDdl>> = {
  PostgreSQL: postgresAccess,
};

const PLATFORM_DDL: Partial<Record<DatabaseDialect, PlatformDdl>> = {
  Supabase: supabasePlatform,
};

const INSERT_SQL: Partial<
  Record<SqlFamily, (table: TableSchema, fields: Record<string, InsertFieldState>) => string>
> = {
  SQLServer: buildSqlServerInsertSql,
};

export function insertSqlFor(
  table: TableSchema,
  fields: Record<string, InsertFieldState>,
  dialect: DatabaseDialect,
): string {
  const family = dialectMeta(dialect)?.family;
  const insert = family && INSERT_SQL[family];
  return insert?.(table, fields) ?? buildInsertSql(table, fields, dialect);
}

export function objectDdlFor(dialect: DatabaseDialect): ObjectDdl | undefined {
  const meta = dialectMeta(dialect);
  if (!meta?.family) return undefined;
  return (meta.capabilities.rowSecurity && ROW_SECURITY_OBJECT_DDL[meta.family]) || OBJECT_DDL[meta.family];
}

export function tableDdlFor(dialect: DatabaseDialect): TableDdl | undefined {
  const family = dialectMeta(dialect)?.family;
  return family && TABLE_DDL[family];
}

export function accessDdlFor(dialect: DatabaseDialect): AccessDdl | undefined {
  const meta = dialectMeta(dialect);
  return meta?.capabilities.rowSecurity ? ACCESS_DDL[meta.family] : undefined;
}

export function platformDdlFor(dialect: DatabaseDialect): PlatformDdl | undefined {
  return PLATFORM_DDL[dialect];
}
