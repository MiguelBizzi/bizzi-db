import { exportSaveFile, type ExportFile } from '@db/core';
import type {
  CollectionSchema,
  DocumentExportFormat,
  DocumentExportRequest,
  ExtJsonMode,
  FilterClause,
  FindRequest,
} from '@db/shared';
import type { FindInputs } from './document/collectionView';
import type { DatabaseDialect } from '../types';
import { formatAccelerator, type Platform } from './commands/accelerator';
import { currentPlatform } from './commands/shortcutLabel';
import { MessageError } from './messageError';
import { ident, moduleFor, qualify, stringLiteral } from './dialectQuote';

export function copyCsvShortcut(platform: Platform = currentPlatform()): string {
  return formatAccelerator('CmdOrCtrl+C', platform);
}

export type DataExportFormat = 'csv' | 'json' | 'markdown' | 'sql';

export interface DataExportInput {
  /** The keys of the values in `rows`. */
  columns: string[];
  /** The names of `columns` that are not the keys; see `resultColumnNames`. */
  columnNames?: ReadonlyMap<string, string>;
  rows: Record<string, unknown>[];
  tableName?: string;
  schema?: string;
  /** Wrap the script so explicit identity values are accepted. */
  identityInsert?: boolean;
}

export const DATA_EXPORT_FORMATS: {
  id: DataExportFormat;
  label: string;
  extension: string;
}[] = [
  { id: 'csv', label: 'CSV', extension: 'csv' }, // i18n-ignore: file format name
  { id: 'json', label: 'JSON', extension: 'json' }, // i18n-ignore: file format name
  { id: 'markdown', label: 'Markdown', extension: 'md' }, // i18n-ignore: file format name
  { id: 'sql', label: 'SQL', extension: 'sql' },
];

export const DOCUMENT_EXPORT_FORMATS: {
  id: DocumentExportFormat;
  label: string;
  extension: string;
}[] = [
  { id: 'jsonArray', label: 'JSON array', extension: 'json' }, // i18n-ignore: shown through documentFormatLabel
  { id: 'ndjson', label: 'NDJSON', extension: 'ndjson' }, // i18n-ignore: file format name
  { id: 'csv', label: 'CSV', extension: 'csv' }, // i18n-ignore: file format name
];

export function documentExportFileName(collection: CollectionSchema, format: DocumentExportFormat): string {
  const ext = DOCUMENT_EXPORT_FORMATS.find((item) => item.id === format)?.extension ?? format;
  return `${sanitizeFileName(collection.name)}_export.${ext}`;
}

export interface DocumentExportTarget {
  connectionId: string;
  collection: CollectionSchema;
  /** The query that produced the documents on screen, not the text in the inputs. */
  inputs: FindInputs;
  filters?: FilterClause[];
  filterTypes?: Record<string, string[]>;
}

/** Exports what the grid's last find read: its filter-bar clauses, or the Advanced filter. */
export function documentExportTargetFor(
  connectionId: string,
  collection: CollectionSchema,
  request: FindRequest,
): DocumentExportTarget {
  return {
    connectionId,
    collection,
    inputs: { filter: request.filter, projection: request.projection, sort: request.sort },
    filters: request.filters ?? [],
    filterTypes: request.filterTypes ?? {},
  };
}

export function documentExportRequest(
  target: DocumentExportTarget,
  format: DocumentExportFormat,
  mode: ExtJsonMode,
): DocumentExportRequest {
  const { collection, inputs } = target;
  return {
    connectionId: target.connectionId,
    ns: { database: collection.database, collection: collection.name },
    filter: inputs.filter,
    projection: inputs.projection,
    sort: inputs.sort,
    format,
    mode,
    fileName: documentExportFileName(collection, format),
    filters: target.filters ?? [],
    filterTypes: target.filterTypes ?? {},
  };
}

// No lookbehind: WebKit before Safari 16.4 rejects the module, and the build targets safari14.
// An unclosed quote or bracket runs to the end, so the scan never starts it over.
const SQL_TOKEN =
  /--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|'[^']*(?:''[^']*)*('?)|\$(?:[\p{L}_][\p{L}\p{N}_]*)?\$|"[^"]*"?|`[^`]*`?|\[[^\]]*(?:\]\][^\]]*)*\]?|[\p{L}\p{N}_$]+|\S/gu;
const TABLE_NAME = /^(?:"([^"]+)"|`([^`]+)`|\[([^\]]+)\]|([\p{L}_][\p{L}\p{N}_$]*))$/u;
const CONTINUES_A_NAME = /^[\p{L}\p{N}_$"`\]]/u;

interface SqlToken {
  text: string;
  start: number;
}

/** Null when a string literal never closes: the literals were misread, as with MySQL's \' escape. */
function sqlTokens(sql: string): SqlToken[] | null {
  const tokens: SqlToken[] = [];
  SQL_TOKEN.lastIndex = 0;
  for (let match = SQL_TOKEN.exec(sql); match; match = SQL_TOKEN.exec(sql)) {
    const [text, closingQuote] = match;
    if (closingQuote === '') return null;
    if (text.startsWith('--') || text.startsWith('/*')) continue;
    tokens.push({ text, start: match.index });
    if (text.length > 1 && text.startsWith('$') && text.endsWith('$')) {
      const close = sql.indexOf(text, SQL_TOKEN.lastIndex);
      SQL_TOKEN.lastIndex = close < 0 ? sql.length : close + text.length;
    }
  }
  return tokens;
}

function outerFromIndex(tokens: SqlToken[]): number {
  let depth = 0;
  return tokens.findIndex(({ text }, index) => {
    if (text === '(') depth += 1;
    else if (text === ')') depth -= 1;
    if (depth !== 0 || text.toLowerCase() !== 'from') return false;
    const previous = tokens[index - 1]?.text.toLowerCase();
    return previous !== '.' && previous !== 'distinct';
  });
}

function tableName(token?: SqlToken): string | undefined {
  const match = token && TABLE_NAME.exec(token.text);
  return match ? match[1] || match[2] || match[3] || match[4] : undefined;
}

export function inferQualifiedTable(sql?: string): { schema: string; table: string } {
  const fallback = { schema: '', table: 'query_result' };
  const tokens = sql ? sqlTokens(sql) : null;
  if (!tokens) return fallback;
  const from = outerFromIndex(tokens);
  if (from < 0) return fallback;
  const qualified = tokens[from + 2]?.text === '.';
  const last = from + (qualified ? 3 : 1);
  const first = tableName(tokens[from + 1]);
  const table = tableName(tokens[last]);
  if (!first || !table) return fallback;
  // A name cut short or a third part would name another table.
  const end = tokens[last].start + tokens[last].text.length;
  const next = tokens[last + 1];
  if (next && (next.text === '.' || (next.start === end && CONTINUES_A_NAME.test(next.text)))) {
    return fallback;
  }
  return { schema: qualified ? first : '', table };
}

function columnNamesOf({ columns, columnNames }: Pick<DataExportInput, 'columns' | 'columnNames'>): string[] {
  return columns.map((key) => columnNames?.get(key) ?? key);
}

/** Why these columns cannot be written in `format`: an INSERT must name each column once. */
export function exportRefusal(
  input: Pick<DataExportInput, 'columns' | 'columnNames'>,
  format: DataExportFormat,
): MessageError | null {
  if (format !== 'sql') return null;
  const names = columnNamesOf(input);
  const unnamed = names.indexOf('');
  const repeated = names.find((name, index) => name !== '' && names.indexOf(name) !== index);
  if (repeated !== undefined) return new MessageError('export.repeatedColumn', { column: repeated });
  if (unnamed >= 0) return new MessageError('export.unnamedColumn', { position: String(unnamed + 1) });
  return null;
}

export function formatExport(
  input: DataExportInput,
  format: DataExportFormat,
  dialect: DatabaseDialect,
): string {
  switch (format) {
    case 'csv':
      return formatCsv(input);
    case 'json':
      return formatJson(input);
    case 'markdown':
      return formatMarkdown(input);
    case 'sql':
      return formatSqlInsert(input, dialect);
  }
}

export function exportFileName(input: DataExportInput, format: DataExportFormat): string {
  const ext = DATA_EXPORT_FORMATS.find((item) => item.id === format)?.extension ?? format;
  const base = sanitizeFileName(input.tableName || 'query_result');
  return `${base}_export.${ext}`;
}

/**
 * Writes text to the clipboard. Webviews only allow that inside the user
 * gesture that asked for it, so text that is still being produced (rows being
 * fetched) goes in as a promise and the write is started right away.
 */
export async function writeClipboard(text: string | Promise<string>): Promise<void> {
  if (typeof text === 'string') {
    await navigator.clipboard.writeText(text);
    return;
  }
  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    const blob = text.then((value) => new Blob([value], { type: 'text/plain' }));
    await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]);
    return;
  }
  await navigator.clipboard.writeText(await text);
}

export async function copyExport(
  input: DataExportInput,
  format: DataExportFormat,
  dialect: DatabaseDialect,
): Promise<void> {
  await writeClipboard(formatExport(input, format, dialect));
}

export function buildExportFile(
  input: DataExportInput,
  format: DataExportFormat,
  dialect: DatabaseDialect,
): ExportFile {
  const meta = DATA_EXPORT_FORMATS.find((item) => item.id === format);
  const body = formatExport(input, format, dialect);
  return {
    fileName: exportFileName(input, format),
    filterLabel: meta?.label ?? format,
    extension: meta?.extension ?? format,
    // The BOM makes Excel read the CSV as UTF-8.
    content: format === 'csv' ? `\uFEFF${body}` : body,
  };
}

export function saveExport(
  input: DataExportInput,
  format: DataExportFormat,
  dialect: DatabaseDialect,
): Promise<string | null> {
  return exportSaveFile(buildExportFile(input, format, dialect));
}

function formatCsv(input: DataExportInput): string {
  const { columns, rows } = input;
  const header = columnNamesOf(input).map(csvField).join(',');
  const body = rows.map((row) => columns.map((column) => csvField(row[column])).join(','));
  return [header, ...body].join('\n');
}

function formatJson({ columns, rows }: DataExportInput): string {
  const payload = rows.map((row) => {
    const object: Record<string, unknown> = {};
    for (const column of columns) {
      object[column] = row[column] === undefined ? null : row[column];
    }
    return object;
  });
  return JSON.stringify(payload, null, 2);
}

function formatMarkdown(input: DataExportInput): string {
  const { columns, rows } = input;
  const header = `| ${columnNamesOf(input).map(mdCell).join(' | ')} |`;
  const divider = `| ${columns.map(() => '---').join(' | ')} |`;
  const body = rows.map((row) => `| ${columns.map((column) => mdCell(row[column])).join(' | ')} |`);
  return [header, divider, ...body].join('\n');
}

function formatSqlInsert(
  input: DataExportInput,
  dialect: DatabaseDialect,
): string {
  const { columns, rows, tableName, schema, identityInsert } = input;
  if (rows.length === 0 || columns.length === 0) return '';
  const refusal = exportRefusal(input, 'sql');
  if (refusal) throw refusal;
  const table = qualify(dialect, schema || '', tableName || 'query_result');
  const cols = columns.map((column) => ident(dialect, column)).join(', ');
  const tuples = rows.map((row) => {
    const values = columns.map((column) => sqlLiteral(row[column], dialect)).join(', ');
    return `(${values})`;
  });
  const chunk = moduleFor(dialect).insertChunkSize;
  const groups: string[][] = [];
  const size = chunk && chunk > 0 ? chunk : tuples.length;
  for (let i = 0; i < tuples.length; i += size) groups.push(tuples.slice(i, i + size));
  let body = groups
    .map((group) => `INSERT INTO ${table} (${cols}) VALUES\n  ${group.join(',\n  ')};`)
    .join('\n');
  if (identityInsert) {
    body = `SET IDENTITY_INSERT ${table} ON;\n${body}\nSET IDENTITY_INSERT ${table} OFF;`;
  }
  return body;
}

function csvField(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = stringifyCell(value);
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function mdCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  return stringifyCell(value).replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');
}

export function sqlLiteral(value: unknown, dialect: DatabaseDialect): string {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'boolean') return moduleFor(dialect).booleanLiteral(value);
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'bigint') return String(value);
  if (value instanceof Date) return moduleFor(dialect).quoteLiteral(value.toISOString());
  if (typeof value === 'object') {
    return moduleFor(dialect).quoteLiteral(JSON.stringify(value));
  }
  return stringLiteral(dialect, String(value));
}

function stringifyCell(value: unknown): string {
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}


function sanitizeFileName(name: string): string {
  const cleaned = name.replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '');
  return cleaned || 'export';
}
