import { dialectModule } from '@db/database';
import { tEn, type T } from '../i18n';
import type { DatabaseDialect, PendingImport, PendingModifications, QueryExecutionResult } from '../types';
import { moduleFor, qualify } from './dialectQuote';
import { objectIdPrefix } from './document/importIds';
import type { PendingByTable } from './pendingByConnection';
import { emptyPending, sentUpdateRows, type TablePendingBundle } from './pendingChanges';
import { commitUnconfirmed, rowStatementResults } from './statementOutcome';

export const PREVIEW_ROWS = 20;
/** Twenty rows can hold megabytes of text, and the preview is drawn on screen. */
export const PREVIEW_CHARS = 20_000;
/** How much of each statement of an import comes back from the server and stays in history. */
export const IMPORT_ECHO_LIMIT = 2000;

export function stageImport(pending: PendingModifications, item: PendingImport): PendingModifications {
  if (pending.tableAction === 'drop') throw new Error('The table is staged to be dropped.');
  const { payload } = item;
  const staged =
    payload.kind === 'documents' && !payload.idPrefix
      ? { ...item, payload: { ...payload, idPrefix: objectIdPrefix() } }
      : item;
  return { ...pending, imports: [...(pending.imports ?? []), staged] };
}

/**
 * An update that stages `item`, or changes nothing when a drop is staged. The id prefix is made here
 * and not in the update, which React can run more than once.
 */
export function importStager(tableId: string, item: PendingImport): (pending: PendingByTable) => PendingByTable {
  const [staged] = stageImport(emptyPending(), item).imports ?? [];
  return (pending) => {
    const current = pending[tableId] ?? emptyPending();
    if (!staged || current.tableAction === 'drop') return pending;
    return { ...pending, [tableId]: stageImport(current, staged) };
  };
}

/** `pending` less the first `count` documents of an import, which leaves staging with its last one. */
export function withoutInsertedDocuments(
  pending: PendingModifications,
  importId: string,
  count: number,
): PendingModifications {
  if (count === 0 || !pending.imports) return pending;
  return {
    ...pending,
    imports: pending.imports.flatMap((item) => {
      const { payload } = item;
      if (item.id !== importId || payload.kind !== 'documents') return [item];
      const documents = payload.documents.slice(count);
      if (documents.length === 0) return [];
      const sample = item.sample.slice(count);
      return [{ ...item, rowCount: documents.length, sample, payload: { ...payload, documents } }];
    }),
  };
}

function importScript(
  bundle: TablePendingBundle,
  statements: string[],
  identityInsert: boolean,
  dialect: DatabaseDialect,
): string {
  const name = qualify(dialect, bundle.schema, bundle.tableName);
  return (
    identityInsert
      ? [`SET IDENTITY_INSERT ${name} ON;`, ...statements, `SET IDENTITY_INSERT ${name} OFF;`]
      : statements
  ).join(moduleFor(dialect).scriptSeparator);
}

/** Every statement of the import, up to about 50 MB of text: for apply only. Empty for documents. */
export function sqlForImport(bundle: TablePendingBundle, item: PendingImport, dialect: DatabaseDialect): string {
  const { payload } = item;
  if (payload.kind !== 'sql' || payload.statements.length === 0) return '';
  return importScript(bundle, payload.statements, payload.identityInsert, dialect);
}

const CLOSING_QUOTE: Record<string, string> = { "'": "'", '"': '"', '`': '`', '[': ']' };

/** The index after the quoted text that opens at `start`. A doubled closing quote is part of the text. */
function afterQuoted(sql: string, start: number): number {
  const close = CLOSING_QUOTE[sql[start]];
  let at = sql.indexOf(close, start + 1);
  while (at !== -1 && sql[at + 1] === close) at = sql.indexOf(close, at + 2);
  return at === -1 ? sql.length : at + 1;
}

/** The start of an INSERT that has one row per line, as `InsertScriptBuilder` writes it. */
function firstRows(statement: string): { sql: string; rows: number } {
  let rows = 0;
  let rowsStart: number | null = null;
  let end = 0;
  let at = 0;
  while (at < statement.length && at <= PREVIEW_CHARS && rows < PREVIEW_ROWS) {
    if (statement[at] in CLOSING_QUOTE) {
      at = afterQuoted(statement, at);
    } else if (statement[at] === ';' || statement.startsWith(',\n', at)) {
      rows += 1;
      end = at;
      at += 2;
    } else {
      if (statement.startsWith('VALUES\n', at)) rowsStart = at + 'VALUES\n'.length;
      at += 1;
    }
  }
  if (rows === 0) {
    const rowShown = rowsStart !== null && rowsStart < PREVIEW_CHARS;
    return { sql: `${statement.slice(0, PREVIEW_CHARS)}…`, rows: rowShown ? 1 : 0 };
  }
  return { sql: `${statement.slice(0, end)};`, rows };
}

/** What a preview leaves out, as the text of a comment. */
export function moreFromFile(left: number, noun: string, fileName: string): string {
  const file = fileName.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ');
  return `${left.toLocaleString('en-US')} more ${noun}${left === 1 ? '' : 's'} from ${file}`;
}

/** The first rows of the import and how many follow. Never reads past the first statement. */
export function importPreviewSql(bundle: TablePendingBundle, item: PendingImport, dialect: DatabaseDialect): string {
  const { payload } = item;
  if (payload.kind !== 'sql' || payload.statements.length === 0) return '';
  const { sql, rows } = firstRows(payload.statements[0]);
  const script = importScript(bundle, [sql], payload.identityInsert, dialect);
  const left = item.rowCount - rows;
  if (left <= 0) return script;
  return `${script}\n-- ${moreFromFile(left, 'row', item.fileName)}`;
}

const rowChangeCount = (bundle: TablePendingBundle) =>
  bundle.inserts.length + sentUpdateRows(bundle).length + bundle.deletes.length;

const importStatementCount = (bundle: TablePendingBundle) =>
  bundle.imports.reduce((total, { payload }) => total + (payload.kind === 'sql' ? payload.statements.length : 0), 0);

/** False for document engines, which have no SQL module but share the drawer. */
const commitsOnDdl = (dialect: DatabaseDialect) => dialectModule(dialect)?.capabilities.transactionalDdl === false;

type ApplyStep = { kind: 'begin' } | { kind: 'rows' | 'action' | 'imports'; bundle: TablePendingBundle };

/**
 * The order an apply runs staged changes in. Where emptying or dropping a table commits, an import would
 * be left half applied by one that runs midway. So every table is emptied first, the rows and imports
 * share one transaction, and drops wait until all of them have succeeded.
 */
export function applyOrder(bundles: TablePendingBundle[], dialect: DatabaseDialect): ApplyStep[] {
  const rows = (bundle: TablePendingBundle): ApplyStep => ({ kind: 'rows', bundle });
  const action = (bundle: TablePendingBundle): ApplyStep => ({ kind: 'action', bundle });
  const imports = (bundle: TablePendingBundle): ApplyStep => ({ kind: 'imports', bundle });
  if (!commitsOnDdl(dialect) || !bundles.some((bundle) => importStatementCount(bundle) > 0)) {
    return bundles.flatMap((bundle) => [rows(bundle), action(bundle), imports(bundle)]);
  }
  const emptied = bundles.filter((bundle) => bundle.tableAction === 'truncate');
  return [
    ...emptied.flatMap((bundle) => [rows(bundle), action(bundle)]),
    ...(emptied.length > 0 ? [{ kind: 'begin' } as const] : []),
    ...bundles.flatMap((bundle) => (emptied.includes(bundle) ? [imports(bundle)] : [rows(bundle), imports(bundle)])),
    ...bundles.filter((bundle) => bundle.tableAction === 'drop').map(action),
  ];
}

function stepStatementCount(step: ApplyStep): number {
  switch (step.kind) {
    case 'begin':
      return 1;
    case 'rows':
      return rowChangeCount(step.bundle);
    case 'action':
      return step.bundle.tableAction ? 1 : 0;
    case 'imports':
      return importStatementCount(step.bundle);
  }
}

/** How many results `rowStatementResults` finds after the transaction opens; an import has one per statement. */
export function rowStatementCount(bundles: TablePendingBundle[], dialect: DatabaseDialect): number {
  return applyOrder(bundles, dialect).reduce((total, step) => total + stepStatementCount(step), 0);
}

/** Table ids. `applied` lists every table whose staged changes are all in the database. */
export interface CommittedChanges {
  emptied: string[];
  applied: string[];
  dropped: string[];
  /** The connection was lost at the COMMIT or the first drop, so whether the rows and imports were saved is not known. */
  maybeApplied: boolean;
}

/** What a failed apply with an import left, or may have left, in the database. */
export function committedBeforeFailure(
  bundles: TablePendingBundle[],
  results: QueryExecutionResult[],
  dialect: DatabaseDialect,
): CommittedChanges {
  const committed: CommittedChanges = { emptied: [], applied: [], dropped: [], maybeApplied: false };
  if (!bundles.some((bundle) => importStatementCount(bundle) > 0)) return committed;
  committed.maybeApplied = commitUnconfirmed(results);
  if (!commitsOnDdl(dialect)) return committed;
  const run = rowStatementResults(results, Infinity);
  const failedAt = run.findIndex((result) => result.error);
  if (failedAt === -1) return committed;
  // A refused DROP has committed what ran before it. One lost with the connection may never have arrived.
  const connectionLost = run[failedAt].errorInfo?.category === 'connection';
  let at = 0;
  let restCommitted = false;
  for (const step of applyOrder(bundles, dialect)) {
    if (step.kind === 'action' && step.bundle.tableAction) {
      const drops = step.bundle.tableAction === 'drop';
      if (at < failedAt) (drops ? committed.dropped : committed.emptied).push(step.bundle.tableId);
      if (drops && (at < failedAt || (at === failedAt && !connectionLost))) restCommitted = true;
      if (drops && at === failedAt && connectionLost) committed.maybeApplied = true;
    }
    at += stepStatementCount(step);
  }
  if (restCommitted) {
    committed.maybeApplied = false;
    const kept = bundles.filter((bundle) => bundle.tableAction !== 'drop').map((bundle) => bundle.tableId);
    committed.applied = [...kept, ...committed.dropped];
  }
  return committed;
}

export function committedNote(
  committed: CommittedChanges,
  bundles: TablePendingBundle[],
  t: T = tEn,
): string | undefined {
  if (committed.applied.length > 0) return t('lib.pending.appliedBeforeFailure');
  const notes: string[] = [];
  if (committed.emptied.length > 0) {
    const tables = bundles
      .filter((bundle) => committed.emptied.includes(bundle.tableId))
      .map((bundle) => `${bundle.schema}.${bundle.tableName}`);
    notes.push(t('lib.pending.emptiedBeforeFailure', { count: tables.length, tables: tables.join(', ') }));
  }
  if (committed.maybeApplied) notes.push(t('lib.pending.importUnconfirmed'));
  return notes.length > 0 ? notes.join(' ') : undefined;
}

/** `committedNote` for an import approved on its own. */
export function unconfirmedImportNote(results: QueryExecutionResult[], t: T = tEn): string | undefined {
  return commitUnconfirmed(results) ? t('lib.pending.importUnconfirmed') : undefined;
}

/** Whether staging `action` removes an import the user may expect to run after it. */
export const emptyDiscardsImport = (pending: PendingModifications, action: 'truncate' | 'drop') =>
  action === 'truncate' && (pending.imports?.length ?? 0) > 0;

/** Whether a staged empty stays done when the import after it fails. */
export function emptyOutlivesImport(bundles: TablePendingBundle[], dialect: DatabaseDialect): boolean {
  return (
    commitsOnDdl(dialect) &&
    bundles.some((bundle) => bundle.tableAction === 'truncate') &&
    bundles.some((bundle) => importStatementCount(bundle) > 0)
  );
}

export function echoLimitFor(bundles: TablePendingBundle[]): number | undefined {
  return bundles.some((bundle) => bundle.imports.length > 0) ? IMPORT_ECHO_LIMIT : undefined;
}
