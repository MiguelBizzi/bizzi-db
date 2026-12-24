import type { DatabaseDialect, PendingImport, PendingModifications } from '../types';
import { moduleFor, qualify } from './dialectQuote';
import type { TablePendingBundle } from './pendingChanges';

const PREVIEW_ROWS = 20;
/** Twenty rows can hold megabytes of text, and the preview is drawn on screen. */
const PREVIEW_CHARS = 20_000;
/** How much of each statement of an import comes back from the server and stays in history. */
export const IMPORT_ECHO_LIMIT = 2000;

export function stageImport(pending: PendingModifications, item: PendingImport): PendingModifications {
  if (pending.tableAction === 'drop') throw new Error('The table is staged to be dropped.');
  return { ...pending, imports: [...(pending.imports ?? []), item] };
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
      at += 1;
    }
  }
  if (rows === 0) return { sql: `${statement.slice(0, PREVIEW_CHARS)}…`, rows: 1 };
  return { sql: `${statement.slice(0, end)};`, rows };
}

/** The first rows of the import and how many follow. Never reads past the first statement. */
export function importPreviewSql(bundle: TablePendingBundle, item: PendingImport, dialect: DatabaseDialect): string {
  const { payload } = item;
  if (payload.kind !== 'sql' || payload.statements.length === 0) return '';
  const { sql, rows } = firstRows(payload.statements[0]);
  const script = importScript(bundle, [sql], payload.identityInsert, dialect);
  const left = item.rowCount - rows;
  if (left <= 0) return script;
  const file = item.fileName.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ');
  return `${script}\n-- ${left.toLocaleString('en-US')} more ${left === 1 ? 'row' : 'rows'} from ${file}`;
}

const rowChangeCount = (bundle: TablePendingBundle) =>
  bundle.inserts.length + bundle.updateRows.length + bundle.deletes.length;

const importStatementCount = (bundle: TablePendingBundle) =>
  bundle.imports.reduce((total, { payload }) => total + (payload.kind === 'sql' ? payload.statements.length : 0), 0);

/**
 * Whether emptying or dropping a table commits the open transaction with statements still to run, which
 * then need a new one to be all-or-nothing.
 */
export function reopensTransaction(bundles: TablePendingBundle[], dialect: DatabaseDialect): boolean {
  return (
    !moduleFor(dialect).capabilities.transactionalDdl &&
    bundles.some((bundle) => bundle.tableAction) &&
    bundles.some((bundle) => importStatementCount(bundle) > 0 || (!bundle.tableAction && rowChangeCount(bundle) > 0))
  );
}

/** How many results `rowStatementResults` finds after the transaction opens; an import has one per statement. */
export function rowStatementCount(bundles: TablePendingBundle[], dialect: DatabaseDialect): number {
  return bundles.reduce(
    (total, bundle) => total + rowChangeCount(bundle) + (bundle.tableAction ? 1 : 0) + importStatementCount(bundle),
    reopensTransaction(bundles, dialect) ? 1 : 0,
  );
}

export function echoLimitFor(bundles: TablePendingBundle[]): number | undefined {
  return bundles.some((bundle) => bundle.imports.length > 0) ? IMPORT_ECHO_LIMIT : undefined;
}
