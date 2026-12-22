import { dialectModule } from '@db/database';
import type { T } from '../i18n';
import type { DatabaseDialect, TableSchema } from '../types';
import { accessDdlFor } from './ddl/registry';
import { wrapTransaction } from './dialectQuote';
import type { TableRef } from './schemaChange';
import { policyChangeKey, publicationKey, rowSecurityKey, type StagedSchemaChange } from './schemaQueue';

export type AccessStep =
  | { kind: 'stage'; change: StagedSchemaChange }
  | { kind: 'unstage'; key: string };

const shared = (table: Pick<TableSchema, 'id' | 'schema'>, dialect: DatabaseDialect) => ({
  tableId: table.id,
  schema: table.schema,
  transactional: dialectModule(dialect)?.capabilities.transactionalDdl !== false,
});

/** For a caller that just read row security as off, which the cached schema may not know yet. */
export function enableRowSecurityStep(table: TableSchema, dialect: DatabaseDialect, t: T): AccessStep {
  return rowSecurityStep({ ...table, rowSecurity: false }, true, dialect, t);
}

/** Asking for the state the table already has withdraws the staged change instead of staging a no-op. */
export function rowSecurityStep(
  table: TableSchema,
  enabled: boolean,
  dialect: DatabaseDialect,
  t: T,
): AccessStep {
  const key = rowSecurityKey(table);
  const ddl = accessDdlFor(dialect);
  if (!ddl || enabled === table.rowSecurity) return { kind: 'unstage', key };
  const warnings = enabled
    ? table.policies?.length
      ? []
      : [t('schema.policies.enableWarning')]
    : [t('schema.policies.disableWarning')];
  return {
    kind: 'stage',
    change: {
      ...shared(table, dialect),
      key,
      objectKind: 'rowSecurity',
      action: 'alter',
      name: table.name,
      title: t(enabled ? 'schema.staged.enableRowSecurity' : 'schema.staged.disableRowSecurity', {
        table: table.name,
      }),
      sql: ddl.setRowSecurity(table, enabled),
      warnings,
    },
  };
}

export function publicationStep(
  table: Pick<TableSchema, 'id' | 'schema' | 'name'>,
  publication: string,
  published: boolean,
  current: boolean,
  dialect: DatabaseDialect,
  t: T,
): AccessStep {
  const key = publicationKey(publication, table);
  const ddl = accessDdlFor(dialect);
  if (!ddl || published === current) return { kind: 'unstage', key };
  return {
    kind: 'stage',
    change: {
      ...shared(table, dialect),
      key,
      objectKind: 'publication',
      action: published ? 'add' : 'drop',
      name: table.name,
      title: t(published ? 'schema.staged.publishTable' : 'schema.staged.unpublishTable', { table: table.name }),
      sql: ddl.setPublished(publication, table, published),
      warnings: [],
    },
  };
}

/** What the switch shows: the staged state if there is one. Undefined when the current state is unknown. */
export function rowSecurityShown(
  table: TableSchema,
  staged: StagedSchemaChange | undefined,
  dialect: DatabaseDialect,
): boolean | undefined {
  if (table.rowSecurity === undefined || !staged) return table.rowSecurity;
  return staged.sql === accessDdlFor(dialect)?.setRowSecurity(table, true);
}

export function rowSecurityLabel(enabled: boolean, staged: boolean, t: T): string {
  if (staged) return t(enabled ? 'schema.policies.onPending' : 'schema.policies.offPending');
  return t(enabled ? 'schema.policies.on' : 'schema.policies.off');
}

export function policyDropChange(
  table: TableSchema,
  policy: string,
  dialect: DatabaseDialect,
  t: T,
): StagedSchemaChange {
  const restrictive = table.policies?.some((entry) => entry.name === policy && !entry.permissive);
  return {
    ...shared(table, dialect),
    key: policyChangeKey(table, policy),
    objectKind: 'policy',
    action: 'drop',
    name: policy,
    parent: `${table.schema}.${table.name}`,
    title: t('schema.staged.dropPolicy', { name: policy, table: table.name }),
    sql: accessDdlFor(dialect)?.dropPolicy(table, policy) ?? '',
    warnings: restrictive ? [t('schema.policies.restrictiveDropWarning')] : [],
  };
}

/** The table New Policy would write one for. */
export function policyTarget(
  dialect: DatabaseDialect | undefined,
  tables: TableSchema[] | undefined,
  tableId: string | undefined,
): TableSchema | undefined {
  if (!dialect || !accessDdlFor(dialect)) return undefined;
  return tables?.find((table) => table.id === tableId && !table.isView);
}

export function createTableScript(
  createSql: string,
  table: TableRef,
  dialect: DatabaseDialect,
  rowSecurity: boolean,
): string {
  const ddl = accessDdlFor(dialect);
  if (!createSql || !ddl || !rowSecurity) return createSql;
  const enable = ddl.setRowSecurity({ schema: table.schema, name: table.name.trim() }, true);
  return wrapTransaction(dialect, `${createSql}\n${enable}`);
}
