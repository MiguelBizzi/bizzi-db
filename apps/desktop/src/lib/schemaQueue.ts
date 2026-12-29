/**
 * Schema edits and deletes waiting in Pending Changes. Creating new objects
 * runs immediately; changing or removing existing ones is staged here and
 * reviewed alongside row changes.
 */

import type { CollectionValidator, Namespace } from '@db/shared';
import type { DatabaseDialect } from '../types';
import { moduleFor, wrapTransaction } from './dialectQuote';

export type SchemaObjectKind =
  | 'column'
  | 'index'
  | 'table'
  | 'view'
  | 'function'
  | 'procedure'
  | 'rowSecurity'
  | 'policy'
  | 'publication'
  | 'user'
  | 'bucket'
  | 'extension'
  | 'role'
  | 'job';

export type SchemaChangeAction = 'add' | 'alter' | 'replace' | 'recreate' | 'drop';

export interface SchemaChangeEffects {
  closeTableId?: string;
  closeRoutineId?: string;
  retargetRoutine?: { fromId: string; schema: string; name: string; preferredId?: string };
  retargetTable?: { fromId: string; toId: string };
}

/** A staged change to a collection, applied through its own IPC call rather than as SQL. */
export type DocumentSchemaOp =
  | { kind: 'dropIndex'; ns: Namespace; name: string }
  | { kind: 'setValidator'; ns: Namespace; validator: CollectionValidator | null };

export interface StagedSchemaChange {
  /** The object changed; staging the same key on the same connection replaces the earlier change. */
  key: string;
  /** The connection it was staged on; set by the app. */
  connectionId?: string;
  objectKind: SchemaObjectKind;
  action: SchemaChangeAction;
  schema: string;
  name: string;
  /** The table a column, index or policy belongs to. */
  parent?: string;
  /** Set on row level security, policy and publication changes. */
  tableId?: string;
  title: string;
  /** Statements without BEGIN/COMMIT. */
  sql: string;
  /** False for statements PostgreSQL refuses inside a transaction (CONCURRENTLY). */
  transactional: boolean;
  warnings: string[];
  effects?: SchemaChangeEffects;
  /** Set on collection changes; `sql` is then a shell preview, never run as SQL. */
  document?: DocumentSchemaOp;
}

export function stageSchemaChange(
  queue: StagedSchemaChange[],
  change: StagedSchemaChange
): StagedSchemaChange[] {
  // Keys name the object only, so two connections with the same table share them.
  const index = queue.findIndex(
    (entry) => entry.key === change.key && entry.connectionId === change.connectionId,
  );
  if (index === -1) return [...queue, change];
  return queue.map((entry, i) => (i === index ? change : entry));
}

export function removeSchemaChange(
  queue: StagedSchemaChange[],
  key: string,
  connectionId: string | undefined,
): StagedSchemaChange[] {
  return queue.filter((entry) => entry.key !== key || entry.connectionId !== connectionId);
}

/** Changes run after row changes, so these would fail against a table that is being dropped. */
export function withoutAccessChanges(
  queue: StagedSchemaChange[],
  connectionId: string,
  tableId: string,
): StagedSchemaChange[] {
  return queue.filter((change) => change.connectionId !== connectionId || change.tableId !== tableId);
}

export function dropConnectionsSchemaChanges(
  queue: StagedSchemaChange[],
  connectionIds: readonly string[],
): StagedSchemaChange[] {
  return queue.filter((entry) => !entry.connectionId || !connectionIds.includes(entry.connectionId));
}

function statementCount(sql: string): number {
  // GO is a client batch separator, so a script can hold several statements
  // without a semicolon between them.
  return sql.split(/^\s*GO\s*$/im).reduce(
    (count, batch) => count + batch.split(/;\s*(?:\n|$)/).filter((part) => part.trim()).length,
    0,
  );
}

export function schemaChangeScript(change: StagedSchemaChange, dialect: DatabaseDialect): string {
  const sql = change.sql.trim();
  if (change.document) return sql;
  return change.transactional && statementCount(sql) > 1 ? wrapTransaction(dialect, sql) : sql;
}

export interface ApplyPlan {
  /** Runs first, as one script. Null when no rows are staged and no DDL can join a transaction. */
  transaction: { sql: string; changes: StagedSchemaChange[] } | null;
  /** Run one at a time, in order, after the transaction. */
  separate: StagedSchemaChange[];
}

export function planApply(
  rowStatements: string,
  queue: StagedSchemaChange[],
  options: { transactionalDdl?: boolean; dialect: DatabaseDialect },
): ApplyPlan {
  const ddlInTransaction = options.transactionalDdl !== false;
  const sqlChanges = queue.filter((change) => !change.document && change.sql.trim());
  const joins = (change: StagedSchemaChange) => ddlInTransaction && change.transactional;
  const changes = sqlChanges.filter(joins);
  const statements = [rowStatements.trim(), ...changes.map((change) => change.sql.trim())].filter(Boolean);
  return {
    transaction:
      statements.length > 0
        ? {
            sql: wrapTransaction(options.dialect, statements.join(moduleFor(options.dialect).scriptSeparator)),
            changes,
          }
        : null,
    separate: sqlChanges.filter((change) => !joins(change)),
  };
}

/**
 * The scripts of `planApply` in order, for the drawer's preview. "Approve all" does not run this text:
 * it sends the plan itself, and `rowStatements` here holds only the first rows of an import.
 */
export function applyAllScripts(
  rowStatements: string,
  queue: StagedSchemaChange[],
  options: { transactionalDdl?: boolean; dialect: DatabaseDialect },
): string[] {
  const { transaction, separate } = planApply(rowStatements, queue, options);
  return [transaction?.sql, ...separate.map((change) => change.sql.trim())].filter((sql) => sql !== undefined);
}

/**
 * Sends each change on its own and stops at the first failure, or once `canSend` says the connection
 * may no longer be the one the changes were staged on. `unsent` counts what was left out while
 * `canSend` said so, also after a failure.
 */
export async function sendInOrder<T>(
  changes: T[],
  send: (change: T) => Promise<string | null>,
  canSend: () => boolean,
  onApplied: (change: T) => void,
): Promise<{ failure: string | null; unsent: number }> {
  for (const [index, change] of changes.entries()) {
    if (!canSend()) return { failure: null, unsent: changes.length - index };
    const failure = await send(change);
    if (failure !== null) return { failure, unsent: canSend() ? 0 : changes.length - index - 1 };
    onApplied(change);
  }
  return { failure: null, unsent: 0 };
}

export function stagedFromPlan(
  plan: { statements: string[]; transactional: boolean; warnings: string[] },
  meta: Omit<StagedSchemaChange, 'sql' | 'transactional' | 'warnings'>,
  dialect: DatabaseDialect,
): StagedSchemaChange {
  return {
    ...meta,
    sql: plan.statements.join(moduleFor(dialect).scriptSeparator),
    transactional: plan.transactional,
    warnings: plan.warnings,
  };
}

/** Staging keys: one staged change per object. */
export function columnChangeKey(table: { id: string }, column: string): string {
  return `column:${table.id}:${column}`;
}

export function columnAddKey(table: { id: string }, column: string): string {
  return `column-add:${table.id}:${column}`;
}

export function indexChangeKey(table: { schema: string }, index: string): string {
  return `index:${table.schema}.${index}`;
}

export function validatorChangeKey(collection: { database: string; name: string }): string {
  return `validator:${collection.database}.${collection.name}`;
}

export function routineChangeKey(routine: { id: string }): string {
  return `routine:${routine.id}`;
}

export function viewChangeKey(view: { id: string }): string {
  return `view:${view.id}`;
}

export function rowSecurityKey(table: { id: string }): string {
  return `rls:${table.id}`;
}

export function policyChangeKey(table: { id: string }, policy: string): string {
  return `policy:${table.id}:${policy}`;
}

export function publicationKey(publication: string, table: { id: string }): string {
  return `publication:${publication}:${table.id}`;
}
