import type { ColumnDefinition } from '../types';
import { tEn, type T } from '../i18n';
import { isJsonType } from './insertRow';
import { jsonFormat, type TreeFormat } from './jsonTree/format';
import type { MessageError } from './messageError';
import { formatCellValue, isSetColumnDefault } from './pendingChanges';
import { rowKeyText } from './rowKey';
import { cellClipboardText, isNumericColumn, stringifyFilterValue } from './tableCellActions';

export type CellKind = 'text' | 'null' | 'missing' | 'default' | 'bool' | 'json';

export interface CellDisplay {
  kind: CellKind;
  text: string;
}

export interface CellSetAction {
  id: string;
  label: string;
  value: unknown;
}

/** How one engine's grid cells are shown, edited and compared. */
export interface CellCodec {
  display(value: unknown, column: ColumnDefinition): CellDisplay;
  editText(value: unknown, column: ColumnDefinition): string;
  /** Throws `CellParseError` with a user message. */
  parse(text: string, column: ColumnDefinition, previous: unknown): unknown;
  equal(a: unknown, b: unknown): boolean;
  isJson(value: unknown, column: ColumnDefinition): boolean;
  /** JSON cells show their `display` text, so column widths measure it instead of a fixed preview. */
  previewsJsonInline?: boolean;
  searchText(value: unknown): string;
  sortKey(value: unknown, column?: ColumnDefinition): string | number | null;
  filterText(value: unknown): string;
  clipboardText(value: unknown): string;
  /** Text of a staged, not yet applied, inserted row's cell (never null or undefined). */
  insertText(value: unknown, t?: T): string;
  /** Extra "Set as" entries beyond Empty/NULL/Default. */
  extraSetActions?(column: ColumnDefinition, t?: T): CellSetAction[];
  /** Whether "Set as → Empty" applies to this value; offered everywhere when absent. */
  allowsEmpty?(value: unknown, column: ColumnDefinition): boolean;
  /** Whether "Filter → Equals" on this cell means `IS NULL`. */
  isNull(value: unknown): boolean;
  /** The value behind a `bool` display, for the badge colour; null when not a boolean. */
  boolValue(value: unknown): boolean | null;
  /** Whether the cell menu offers Greater than / Less than. */
  isNumeric(value: unknown, column: ColumnDefinition): boolean;
  /** A row's key (see `rowKeyOf`) as a stable string, for selection, pending-change and React keys; `rowKeyText` when absent. */
  rowKey?(value: unknown): string;
  /** How the JSON editor reads and writes this engine's values. */
  json: TreeFormat;
}

export class CellParseError extends Error {
  private readonly source?: MessageError;

  constructor(message: string | MessageError) {
    super(typeof message === 'string' ? message : message.message);
    this.name = 'CellParseError';
    if (typeof message !== 'string') this.source = message;
  }

  /** The message in the reader's language when it came from the catalog, otherwise as written. */
  text(t: T): string {
    return this.source ? this.source.text(t) : this.message;
  }
}

function isArrayColumn(column: ColumnDefinition): boolean {
  return column.type.trim().endsWith('[]');
}

function isJsonValue(value: unknown): boolean {
  return typeof value === 'object' && value !== null && !isSetColumnDefault(value);
}

/** An array of JSON values (`jsonb[]`) is written as a PostgreSQL array, not as JSON. */
export function isJsonColumn(column: ColumnDefinition): boolean {
  return isJsonType(column.type) && !isArrayColumn(column);
}

// Runs for every cell drawn, so it never parses.
function isJsonText(value: unknown, column: ColumnDefinition): value is string {
  return typeof value === 'string' && isJsonColumn(column) && /^\s*[{[]/.test(value);
}

function jsonPreview(text: string): string {
  return text.length > 24 ? `${text.slice(0, 24)}...` : text;
}

/** Whether the JSON editor can open this cell: a JSON cell, or text that looks like an object or array. */
export function canOpenJson(value: unknown, column: ColumnDefinition, codec: Pick<CellCodec, 'isJson'>): boolean {
  if (isArrayColumn(column)) return false;
  if (codec.isJson(value, column)) return true;
  if (typeof value !== 'string') return false;
  const text = value.trim();
  // A query result may not say its column is an array, and PostgreSQL writes those as `{a,b}`.
  return (/^\{\s*["}]/.test(text) && text.endsWith('}')) || (text.startsWith('[') && text.endsWith(']'));
}

/** Exact numbers arrive as text, where `10` sorts before `9`. PostgreSQL puts NaN above every number. */
function numericSortKey(text: string): string | number {
  if (text === 'NaN') return Infinity;
  const number = text.trim() === '' ? NaN : Number(text);
  return Number.isNaN(number) ? text : number;
}

/**
 * The grid's behaviour before engines had codecs. Edited text is staged as
 * typed (the database casts it), and search/compare use `String()`, so a JSON
 * cell searches as "[object Object]". Kept as is: changing it changes SQL.
 */
export const sqlCellCodec: CellCodec = {
  display(value, column) {
    if (isJsonValue(value)) return { kind: 'json', text: jsonPreview(JSON.stringify(value)) };
    if (isJsonText(value, column)) return { kind: 'json', text: jsonPreview(value.trimStart()) };
    if (value === null || value === undefined) return { kind: 'null', text: 'NULL' };
    if (isSetColumnDefault(value)) return { kind: 'default', text: 'DEFAULT' };
    if (typeof value === 'boolean') return { kind: 'bool', text: value ? 'TRUE' : 'FALSE' };
    return { kind: 'text', text: String(value) };
  },
  editText(value) {
    return isSetColumnDefault(value) ? '' : String(value ?? '');
  },
  parse(text) {
    return text;
  },
  equal(a, b) {
    // The JSON editor saves a freshly parsed object, which always counts as a
    // change; `String()` would make every pair of objects "[object Object]".
    if (isJsonValue(a) && isJsonValue(b)) return a === b;
    return String(a) === String(b);
  },
  isJson(value, column) {
    return isJsonValue(value) || isJsonText(value, column);
  },
  json: jsonFormat,
  searchText(value) {
    return String(value ?? '');
  },
  // Mirrors what `<` does on the raw values: booleans compare as numbers and
  // objects as their `String()` form.
  sortKey(value, column) {
    if (value === null || value === undefined) return null;
    if (typeof value === 'string' && column && isNumericColumn(column)) return numericSortKey(value);
    if (typeof value === 'number' || typeof value === 'string') return value;
    if (typeof value === 'boolean') return value ? 1 : 0;
    return String(value);
  },
  filterText: stringifyFilterValue,
  clipboardText: cellClipboardText,
  insertText: formatCellValue,
  isNull(value) {
    return value === null || value === undefined;
  },
  boolValue(value) {
    return typeof value === 'boolean' ? value : null;
  },
  isNumeric(value, column) {
    return value !== null && value !== undefined && isNumericColumn(column);
  },
  rowKey: rowKeyText,
};

export type CellEditOutcome =
  | { kind: 'stage'; value: unknown }
  | { kind: 'unchanged' }
  | { kind: 'invalid'; message: string; keepEditing: boolean };

/**
 * What submitting the inline editor does. Enter on text the codec refuses keeps
 * the editor open with the message; losing focus cancels the edit instead, as
 * an editor reopened without focus could not be left except by Escape.
 */
export function resolveCellEdit(
  codec: Pick<CellCodec, 'parse' | 'equal'>,
  column: ColumnDefinition | undefined,
  previous: unknown,
  text: string,
  trigger: 'enter' | 'blur',
  t: T = tEn
): CellEditOutcome {
  let value: unknown = text;
  if (column) {
    try {
      value = codec.parse(text, column, previous);
    } catch (error) {
      if (!(error instanceof CellParseError)) throw error;
      return { kind: 'invalid', message: error.text(t), keepEditing: trigger === 'enter' };
    }
  }
  return codec.equal(previous, value) ? { kind: 'unchanged' } : { kind: 'stage', value };
}
