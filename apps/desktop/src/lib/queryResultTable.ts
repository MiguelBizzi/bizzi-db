import { tEn, type T } from '../i18n';
import type { ColumnDefinition, QueryExecutionResult, TableSchema } from '../types';
import { inferQualifiedTable } from './dataExport';
import { resultTotalRows } from './queryPaging';
import { rowsReadOnlyReason } from './schemaScope';

export interface QueryResultAnalysis {
  /** Table the grid renders: the source table when editable, a read-only stand-in otherwise. */
  table: TableSchema;
  /** Real schema table the rows come from; set only when edits can be written back. */
  sourceTable?: TableSchema;
  editable: boolean;
  readOnlyReason?: string;
  /** Result columns that are not plain source columns (aliases, expressions). */
  readOnlyColumns: Set<string>;
  /** See `resultColumnNames`. */
  columnNames?: ReadonlyMap<string, string>;
}

type ResultShape = Pick<
  QueryExecutionResult,
  'query' | 'columns' | 'columnKeys' | 'rows' | 'pageOffset' | 'totalRows'
>;

// A bracketed name must not start with a digit, so PostgreSQL's `tags[1]` is not one.
const QUOTED_IDENT = String.raw`"[^"]*"|\`(?:[^\`]|\`\`)+\`|\[[A-Za-z_](?:[^\]]|\]\])*\]`;
const IDENT = String.raw`${QUOTED_IDENT}|[A-Za-z_][\w$]*`;
const QUOTED_IDENTS = new RegExp(QUOTED_IDENT, 'g');
const TOKENS = new RegExp(String.raw`${QUOTED_IDENT}|[\w$]+|[\s\S]`, 'g');
const CLAUSE_START = String.raw`where|order|limit|offset|fetch|for`;
const FROM_TARGET = new RegExp(
  String.raw`\bfrom\s+(${IDENT})(?:\s*\.\s*(${IDENT}))?` +
    String.raw`(?:\s+(?:as\s+)?(?!(?:${CLAUSE_START})\b)(?:${IDENT}))?` +
    String.raw`\s*(?:\b(?:${CLAUSE_START})\b|$)`,
  'i'
);
const UNSUPPORTED_CLAUSE =
  /\b(join|union|intersect|except|group\s+by|distinct|having|over|into|lateral)\b/i;
const AGGREGATE =
  /\b(count|sum|avg|min|max|array_agg|string_agg|json_agg|jsonb_agg|bool_and|bool_or)\s*\(/i;

/** Drops comments and string literals so keyword scans only see real SQL. */
function scrub(sql: string): string {
  return sql
    .replace(/--[^\n]*/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/'(?:[^']|'')*'/g, "''")
    .trim()
    .replace(/;+\s*$/, '');
}

/**
 * Empties parenthesised groups after the outer WHERE. Nothing nested there can
 * change which table the rows come from, so `id IN (SELECT …)` stays editable.
 * Unbalanced text is returned as is, so a misread never hides a UNION.
 */
function collapseConditions(scrubbed: string): string {
  let depth = 0;
  let inWhere = false;
  let out = '';
  for (const [token] of scrubbed.matchAll(TOKENS)) {
    if (token === ')') depth -= 1;
    if (depth < 0) return scrubbed;
    if (depth === 0 && /^where$/i.test(token)) inWhere = true;
    if (!inWhere || depth === 0) out += token;
    if (token === '(') depth += 1;
  }
  if (depth !== 0) return scrubbed;
  return out.replace(/\bis\s+(?:not\s+)?distinct\s+from\b/gi, '=');
}

function unquote(ident: string): { name: string; quoted: boolean } {
  if (ident.startsWith('"')) return { name: ident.slice(1, -1), quoted: true };
  // MySQL and SQL Server quoting does not make a name case-sensitive.
  if (ident.startsWith('`')) return { name: ident.slice(1, -1).replaceAll('``', '`'), quoted: false };
  if (ident.startsWith('[')) return { name: ident.slice(1, -1).replaceAll(']]', ']'), quoted: false };
  return { name: ident, quoted: false };
}

function namesMatch(candidate: string, ref: { name: string; quoted: boolean }): boolean {
  return ref.quoted ? candidate === ref.name : candidate.toLowerCase() === ref.name.toLowerCase();
}

function structureProblem(scrubbed: string, t: T): string | null {
  if (!/^select\b/i.test(scrubbed)) return t('lib.queryResult.onlySelect');
  const withoutQuotedIdents = scrubbed.replace(QUOTED_IDENTS, '""');
  if (UNSUPPORTED_CLAUSE.test(withoutQuotedIdents) || AGGREGATE.test(withoutQuotedIdents)) {
    return t('lib.queryResult.clauses');
  }
  if (/\(\s*select\b/i.test(withoutQuotedIdents)) {
    return t('lib.queryResult.subqueries');
  }
  if ((withoutQuotedIdents.match(/\bfrom\b/gi) ?? []).length !== 1) {
    return t('lib.queryResult.singleTable');
  }
  return null;
}

function parseFromTarget(scrubbed: string): {
  schema?: { name: string; quoted: boolean };
  table: { name: string; quoted: boolean };
} | null {
  const match = scrubbed.match(FROM_TARGET);
  if (!match) return null;
  const first = unquote(match[1]);
  if (!match[2]) return { table: first };
  return { schema: first, table: unquote(match[2]) };
}

function resolveTable(
  target: NonNullable<ReturnType<typeof parseFromTarget>>,
  tables: TableSchema[]
): TableSchema | 'ambiguous' | undefined {
  const matches = tables.filter(
    (candidate) =>
      namesMatch(candidate.name, target.table) &&
      (!target.schema || namesMatch(candidate.schema, target.schema))
  );
  if (matches.length <= 1) return matches[0];
  const inPublic = matches.filter((candidate) => candidate.schema === 'public');
  return inPublic.length === 1 ? inPublic[0] : 'ambiguous';
}

/** The key of each result column in the result's rows, in query order. */
export function resultColumnKeys(result: Pick<ResultShape, 'columns' | 'columnKeys' | 'rows'>): string[] {
  const keys = result.columnKeys ?? result.columns;
  if (keys) return keys;
  const first = result.rows?.[0];
  return first ? Object.keys(first) : [];
}

/** The name the query gave each column key. Unset when the keys are the names. */
export function resultColumnNames(
  result: Pick<ResultShape, 'columns' | 'columnKeys'>
): ReadonlyMap<string, string> | undefined {
  const { columns, columnKeys } = result;
  if (!columns || !columnKeys) return undefined;
  return new Map(columnKeys.map((key, index) => [key, columns[index]]));
}

function editabilityProblem(
  source: TableSchema | 'ambiguous' | undefined,
  columns: string[],
  t: T
): string | null {
  if (source === 'ambiguous') return t('lib.queryResult.ambiguousTable');
  if (!source) return t('lib.queryResult.sourceMissing');
  if (source.isView) return t('lib.queryResult.view');
  const locked = rowsReadOnlyReason(source, t);
  if (locked) return locked;
  if (new Set(columns).size !== columns.length) return t('lib.queryResult.duplicateColumns');
  const keys = source.columns.filter((column) => column.isPrimary);
  if (keys.length === 0) return t('lib.queryResult.noPrimaryKey');
  if (keys.length > 1) return t('lib.queryResult.compositeKey');
  if (!columns.includes(keys[0].name)) {
    return t('lib.queryResult.selectKey', { name: keys[0].name });
  }
  return null;
}

export function analyzeQueryResult(
  result: ResultShape,
  tables: TableSchema[],
  t: T = tEn
): QueryResultAnalysis {
  const keys = resultColumnKeys(result);
  const columnNames = resultColumnNames(result);
  const columns = keys.map((key) => columnNames?.get(key) ?? key);
  const rowCount = resultTotalRows(result);
  const scrubbed = collapseConditions(scrub(result.query));

  const structure = structureProblem(scrubbed, t);
  const target = structure ? null : parseFromTarget(scrubbed);
  const resolved = target ? resolveTable(target, tables) : undefined;
  const problem =
    structure ??
    (target ? editabilityProblem(resolved, columns, t) : t('lib.queryResult.singleTable'));

  const mappedFrom = typeof resolved === 'object' ? resolved : undefined;
  const readOnlyColumns = new Set<string>();
  const mappedColumns: ColumnDefinition[] = keys.map((key, index) => {
    const known = mappedFrom?.columns.find((column) => column.name === columns[index]);
    if (known?.name === key) return known;
    readOnlyColumns.add(key);
    if (known) return { ...known, name: key, isPrimary: false };
    return { name: key, type: 'unknown', isNullable: true };
  });

  if (!problem && mappedFrom) {
    return {
      table: { ...mappedFrom, columns: mappedColumns, rowCount },
      sourceTable: mappedFrom,
      editable: true,
      readOnlyColumns,
      columnNames,
    };
  }

  const { schema, table: name } = inferQualifiedTable(result.query);
  return {
    table: {
      id: `query:${schema}.${name}`,
      name,
      schema,
      rowCount,
      sizeMb: 0,
      tags: [],
      columns: mappedColumns,
      indexes: [],
      createdAt: '',
      updatedAt: '',
      isView: true,
    },
    editable: false,
    readOnlyReason: problem ?? undefined,
    readOnlyColumns,
    columnNames,
  };
}
