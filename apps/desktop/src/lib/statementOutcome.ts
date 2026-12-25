import { tEn, type T } from '../i18n';
import type { QueryExecutionResult } from '../types';

export type OutcomeTone = 'success' | 'warning' | 'neutral';

export interface StatementOutcome {
  message: string;
  tone: OutcomeTone;
  /** False when there is no result set to put in a grid. */
  returnsRows: boolean;
}

type CountedResult = Pick<
  QueryExecutionResult,
  'query' | 'rows' | 'affectedRows' | 'matchedRows' | 'pageSize' | 'totalRows'
>;

const TOKEN =
  /--[^\n]*|\/\*[\s\S]*?\*\/|'(?:[^']|'')*'|"(?:[^"]|"")*"|`[^`]*`|\[[^\]]*\]|[A-Za-z_][\w$]*|[()]/g;
const WORD = /^[A-Za-z_]/;
const CTE_BODY = new Set(['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'MERGE', 'VALUES', 'TABLE']);
const READS = new Set(['SELECT', 'VALUES', 'TABLE', 'SHOW', 'DESCRIBE', 'DESC', 'EXPLAIN']);
type RowKey = 'inserted' | 'updated' | 'deleted' | 'affected' | 'upserted';

const ROW_VERBS: Record<string, RowKey> = {
  INSERT: 'inserted',
  UPDATE: 'updated',
  DELETE: 'deleted',
  REPLACE: 'affected',
  MERGE: 'affected',
};
const DDL_VERBS = { CREATE: 'created', ALTER: 'altered', DROP: 'dropped' } as const;
const OBJECTS = {
  TABLE: 'table',
  VIEW: 'view',
  'MATERIALIZED VIEW': 'materializedView',
  INDEX: 'index',
  FUNCTION: 'function',
  PROCEDURE: 'procedure',
  TRIGGER: 'trigger',
  SCHEMA: 'schema',
  DATABASE: 'database',
  SEQUENCE: 'sequence',
} as const;
/** Named so that `CREATE USER table` is not read as a table. */
const OTHER_OBJECTS = new Set(['TYPE', 'EXTENSION', 'ROLE', 'USER', 'POLICY', 'EVENT', 'LOGIN']);

type ObjectName = keyof typeof OBJECTS;

function isDdlVerb(word: string): word is keyof typeof DDL_VERBS {
  return Object.hasOwn(DDL_VERBS, word);
}

function isDdl(words: string[]): boolean {
  return words[0] === 'TRUNCATE' || isDdlVerb(words[0] ?? '');
}

/** Upper-cased bare words outside parentheses, starting at the main verb of a `WITH`. */
function statementWords(sql: string): string[] {
  let depth = 0;
  const words: string[] = [];
  for (const [token] of sql.matchAll(TOKEN)) {
    if (token === '(') depth += 1;
    else if (token === ')') depth -= 1;
    else if (depth === 0 && WORD.test(token)) words.push(token.toUpperCase());
  }
  if (words[0] !== 'WITH') return words;
  const main = words.findIndex((word) => CTE_BODY.has(word));
  return main > 0 ? words.slice(main) : words;
}

function rowVerb(words: string[]): RowKey | undefined {
  const verb = ROW_VERBS[words[0]];
  if (verb !== 'inserted') return verb;
  const text = words.join(' ');
  // MySQL counts 2 for each row an upsert updates, so the number is not a row count.
  if (text.includes('ON DUPLICATE KEY UPDATE')) return 'affected';
  if (text.includes('ON CONFLICT') && text.includes('DO UPDATE')) return 'upserted';
  return verb;
}

function isTransactionStart(words: string[]): boolean {
  if (words[0] === 'START') return words[1] === 'TRANSACTION';
  // T-SQL also opens a block with BEGIN.
  return (
    words[0] === 'BEGIN' &&
    (words.length === 1 || /^(TRAN|TRANSACTION|WORK|ISOLATION|READ)$/.test(words[1]))
  );
}

function isTransactionEnd(words: string[]): boolean {
  if (words[0] === 'ROLLBACK') return !words.includes('TO');
  return words[0] === 'COMMIT' || words[0] === 'END';
}

function ddlObject(words: string[]): ObjectName | undefined {
  if (words[0] === 'TRUNCATE') return 'TABLE';
  if (!isDdlVerb(words[0] ?? '')) return undefined;
  const at = words.findIndex(
    (word, index) => index > 0 && (Object.hasOwn(OBJECTS, word) || OTHER_OBJECTS.has(word)),
  );
  if (at < 0 || OTHER_OBJECTS.has(words[at])) return undefined;
  return words[at - 1] === 'MATERIALIZED' ? 'MATERIALIZED VIEW' : (words[at] as ObjectName);
}

function ddlMessage(words: string[], t: T): string | undefined {
  const [verb] = words;
  if (verb === 'TRUNCATE') return t('outcome.truncated');
  const object = ddlObject(words);
  if (!object || !isDdlVerb(verb)) return undefined;
  const message = t(`outcome.${DDL_VERBS[verb]}.${OBJECTS[object]}`);
  const text = words.join(' ');
  if (text.includes('IF NOT EXISTS')) return t('outcome.ifNotExists', { message });
  if (text.includes('IF EXISTS')) return t('outcome.ifExists', { message });
  return message;
}

/** Undefined when the statement is not one with its own wording. */
function otherMessage(words: string[], t: T): string | undefined {
  if (isTransactionStart(words)) return t('outcome.transactionStarted');
  if (words[0] === 'ROLLBACK') {
    return t(
      isTransactionEnd(words) ? 'outcome.transactionRolledBack' : 'outcome.savepointRestored',
    );
  }
  if (isTransactionEnd(words)) return t('outcome.transactionCommitted');
  if (words[0] === 'GRANT') return t('outcome.granted');
  if (words[0] === 'REVOKE') return t('outcome.revoked');
  return ddlMessage(words, t);
}

function writeOutcome(words: string[], verb: RowKey, result: CountedResult, t: T) {
  const affected = result.affectedRows ?? 0;
  const matched = result.matchedRows ?? affected;
  if (matched > affected) {
    return {
      message: t('outcome.matched', { count: matched, changed: affected }),
      tone: 'success' as const,
    };
  }
  if (affected > 0) {
    return { message: t(`outcome.${verb}`, { count: affected }), tone: 'success' as const };
  }
  return {
    message: t(words[0] === 'INSERT' ? 'outcome.noneInserted' : 'outcome.noneMatched'),
    tone: 'warning' as const,
  };
}

export function statementOutcome(result: CountedResult, t: T = tEn): StatementOutcome {
  const words = statementWords(result.query);
  const loaded = result.rows?.length ?? 0;
  const verb = rowVerb(words);
  if (verb) return { ...writeOutcome(words, verb, result, t), returnsRows: loaded > 0 };
  if (loaded > 0) {
    const uncounted = result.pageSize !== undefined && result.totalRows === undefined;
    const message = uncounted
      ? t('outcome.loaded', { count: loaded })
      : t('outcome.rows', { count: result.totalRows ?? loaded });
    return { message, tone: 'neutral', returnsRows: true };
  }
  if (READS.has(words[0]) && !words.includes('INTO')) {
    return { message: t('outcome.noneReturned'), tone: 'neutral', returnsRows: true };
  }
  const affected = result.affectedRows ?? 0;
  const message =
    otherMessage(words, t) ??
    (affected > 0 ? t('outcome.affected', { count: affected }) : t('outcome.completed'));
  return { message, tone: 'success', returnsRows: false };
}

function statementName(words: string[], t: T): string {
  if (words.length === 0) return t('outcome.statement');
  const object = ddlObject(words);
  return object ? `${words[0]} ${object}` : words[0];
}

export function resultTabLabel(result: QueryExecutionResult, t: T = tEn): string {
  const words = statementWords(result.query);
  const name = statementName(words, t);
  if (result.error) return t('outcome.failed', { statement: name });
  if (rowVerb(words)) {
    const count = result.matchedRows ?? result.affectedRows ?? 0;
    return `${name} · ${t('outcome.rows', { count })}`;
  }
  if (!statementOutcome(result, t).returnsRows) return name;
  const count = result.totalRows ?? result.rows?.length ?? 0;
  return `${name} · ${t('outcome.rows', { count })}`;
}

/**
 * Row count of a logged statement, or null when it has none. A zero is stated
 * plainly: entries logged for MySQL before counts were read all hold 0.
 */
export function loggedRowsText(query: string, count: number, t: T = tEn): string | null {
  const words = statementWords(query);
  const verb = rowVerb(words);
  if (verb) return t(`outcome.${verb}`, { count });
  return READS.has(words[0]) || count > 0 ? t('outcome.rows', { count }) : null;
}

/** What a failed script left behind: statements never sent, and work undone by the rollback. */
export function scriptFailureNote(
  results: QueryExecutionResult[],
  statementCount: number,
  transactionalDdl: boolean,
  t: T = tEn,
): string | undefined {
  if (!results.some((result) => result.error)) return undefined;
  let inTransaction = false;
  for (const result of results) {
    const words = statementWords(result.query);
    if (result.error) break;
    if (isTransactionStart(words)) inTransaction = true;
    else if (isTransactionEnd(words)) inTransaction = false;
    // Without transactional DDL the engine commits before running it.
    else if (!transactionalDdl && isDdl(words)) inTransaction = false;
  }
  const skipped = statementCount - results.length;
  const notes: string[] = [];
  if (skipped > 0) notes.push(t('outcome.skipped', { count: skipped }));
  if (inTransaction) notes.push(t('outcome.undone'));
  return notes.length > 0 ? notes.join(' ') : undefined;
}

/** Whether the COMMIT got no answer from the server, so that what it saved is not known. */
export function commitUnconfirmed(results: QueryExecutionResult[]): boolean {
  const failed = results.find((result) => result.error);
  if (!failed || statementWords(failed.query)[0] !== 'COMMIT') return false;
  const info = failed.errorInfo;
  return info?.category === 'connection' || (!info?.code && info?.vendorCode === undefined);
}

export interface AppliedSummary {
  message: string;
  tone: 'success' | 'warning';
}

/** SQL Server needs `SET IDENTITY_INSERT` around an INSERT that gives the identity a value. */
function withoutIdentityToggles(results: QueryExecutionResult[]): QueryExecutionResult[] {
  return results.filter((result) => {
    const words = statementWords(result.query);
    return words[0] !== 'SET' || words[1] !== 'IDENTITY_INSERT';
  });
}

/** The INSERT among the results of a script that adds one row. */
export function insertedRowResult(
  results: QueryExecutionResult[],
): QueryExecutionResult | undefined {
  return withoutIdentityToggles(results).at(-1);
}

/** The `count` results after the transaction opened; schema changes come after them. */
export function rowStatementResults(
  results: QueryExecutionResult[],
  count: number,
): QueryExecutionResult[] {
  const begin = results.findIndex((result) => isTransactionStart(statementWords(result.query)));
  return withoutIdentityToggles(results.slice(begin + 1)).slice(0, count);
}

/** Sums up an apply from Pending Changes. A row change is one statement; an import is several, each with many rows. */
export function appliedSummary(
  results: QueryExecutionResult[],
  schemaChangeCount = 0,
  t: T = tEn,
): AppliedSummary {
  const rows = new Map<RowKey, number>();
  let missed = 0;
  let truncated = 0;
  let dropped = 0;
  for (const result of results) {
    const words = statementWords(result.query);
    const verb = rowVerb(words);
    if (verb) {
      const touched = result.matchedRows ?? result.affectedRows ?? 0;
      if (touched === 0) missed += 1;
      rows.set(verb, (rows.get(verb) ?? 0) + touched);
    } else if (words[0] === 'TRUNCATE') truncated += 1;
    else if (words[0] === 'DROP') dropped += 1;
  }
  const parts = [...rows]
    .filter(([, count]) => count > 0)
    .map(([verb, count]) => t(`outcome.${verb}`, { count }));
  if (truncated > 0) parts.push(t('outcome.tablesTruncated', { count: truncated }));
  if (dropped > 0) parts.push(t('outcome.tablesDropped', { count: dropped }));
  if (schemaChangeCount > 0) {
    parts.push(t('outcome.schemaChanges', { count: schemaChangeCount }));
  }
  const done = parts.join(', ');
  if (missed === 0) {
    return { message: done || t('lib.document.applied.single'), tone: 'success' };
  }
  const warning = t('outcome.missed', { count: missed });
  return { message: done ? `${done}. ${warning}` : warning, tone: 'warning' };
}
