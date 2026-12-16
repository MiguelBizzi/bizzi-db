import { documentValueParse } from '@db/core';
import type { ColumnDefinition, DocValue } from '@db/shared';
import { tEn, type T } from '../../i18n';
import { CellParseError, type CellCodec } from '../cellCodec';
import { MessageError } from '../messageError';
import { convertScalar, DocEditError, scalarText, scalarTypeOf, type ScalarType } from './docEdit';
import { formatEditable, collapsedPrefix, formatShell, inlinePreview, previewText, typeLabel } from './docTree';

/**
 * A field the document does not have. Distinct from BSON null: `{ a: null }`
 * and `{}` are different documents, and saving one as the other would add or
 * drop a key.
 */
export const MISSING_FIELD = Object.freeze({ cell: 'missingField' as const });
/** Staged by "Remove field": the key is dropped from the document on apply. */
export const REMOVE_FIELD = Object.freeze({ cell: 'removeField' as const });

type Absent = typeof MISSING_FIELD | typeof REMOVE_FIELD;
export type DocumentCell = DocValue | Absent;

const isAbsent = (v: DocumentCell): v is Absent => v === MISSING_FIELD || v === REMOVE_FIELD;

/**
 * A grid cell as BSON. The grid's own "Set as" entries stage `null` (NULL) and
 * `''` (Empty), so those raw values are read as BSON null and an empty string.
 */
export function cellDocValue(value: unknown): DocumentCell {
  if (value === MISSING_FIELD || value === REMOVE_FIELD) return value as Absent;
  if (value === null || value === undefined) return { t: 'null' };
  if (typeof value === 'string') return { t: 'string', v: value };
  if (typeof value === 'object' && typeof (value as { t?: unknown }).t === 'string') return value as DocValue;
  if (typeof value === 'object') throw new CellParseError(new MessageError('document.cell.unreadable'));
  return { t: 'string', v: String(value) };
}

const COLUMN_SCALAR_TYPES: Record<string, ScalarType> = {
  int: 'int32',
  long: 'int64',
  double: 'double',
  decimal: 'decimal128',
  bool: 'bool',
  date: 'date',
  objectId: 'objectId',
};

/** The editor type for a cell with no typed value yet, from the column's BSON alias. */
export function scalarTypeForColumn(column: ColumnDefinition): ScalarType {
  return COLUMN_SCALAR_TYPES[column.type] ?? 'string';
}

/** Columns whose empty cells edit as a string (see `scalarTypeForColumn`). */
const STRING_LIKE_COLUMNS = new Set(['string', 'mixed', 'null']);

const NUMERIC = new Set<DocValue['t']>(['int32', 'int64', 'double', 'decimal128']);

function key(cell: DocumentCell): string {
  // NUL cannot start the editable text of any value, so these never collide.
  if (isAbsent(cell)) return cell === MISSING_FIELD ? '\u0000missing' : '\u0000remove';
  return formatEditable(cell);
}

function plainText(cell: DocumentCell): string {
  if (isAbsent(cell) || cell.t === 'null') return '';
  return scalarTypeOf(cell) ? scalarText(cell) : formatEditable(cell);
}

function unquotedString(text: string): string {
  if (text === '') return '""';
  const flat = collapsedPrefix(text, 80);
  return flat.length > 80 ? flat.slice(0, 79) + '…' : flat;
}

export const documentCellCodec: CellCodec = {
  previewsJsonInline: true,
  display(value, column) {
    const cell = cellDocValue(value);
    if (isAbsent(cell)) return { kind: 'missing', text: '' };
    switch (cell.t) {
      case 'null':
        return { kind: 'null', text: 'NULL' };
      case 'bool':
        return { kind: 'bool', text: cell.v ? 'true' : 'false' };
      case 'object':
      case 'array':
        return { kind: 'json', text: inlinePreview(cell) };
      case 'string':
        // A `mixed` column keeps its quotes so 31 and "31" stay apart.
        return { kind: 'text', text: column.type === 'string' ? unquotedString(cell.v) : inlinePreview(cell, 80) };
      default:
        return { kind: 'text', text: inlinePreview(cell, 80) };
    }
  },
  editText(value) {
    const cell = cellDocValue(value);
    return isAbsent(cell) ? '' : scalarText(cell);
  },
  parse(text, column, previous) {
    const cell = cellDocValue(previous);
    const empty = isAbsent(cell) || cell.t === 'null';
    // The editor opens empty on these, so leaving it untouched is no change.
    if (empty && text === '') return cell;
    const type = empty ? scalarTypeForColumn(column) : scalarTypeOf(cell);
    if (!type) {
      // Binary, regex, timestamp and the like open with empty text too.
      if (text === '') return cell;
      throw new CellParseError(new MessageError('document.cell.notEditable', { type: typeLabel(cell as DocValue) }));
    }
    try {
      return convertScalar(text, type);
    } catch (error) {
      if (error instanceof DocEditError) throw new CellParseError(error);
      throw error;
    }
  },
  equal(a, b) {
    return key(cellDocValue(a)) === key(cellDocValue(b));
  },
  isJson(value) {
    const cell = cellDocValue(value);
    return !isAbsent(cell) && (cell.t === 'object' || cell.t === 'array');
  },
  json: {
    text(value) {
      const cell = cellDocValue(value);
      return isAbsent(cell) ? '' : formatShell(cell);
    },
    parse: documentValueParse,
  },
  searchText: (value) => plainText(cellDocValue(value)),
  // Numbers become `Number` only to order the page; the stored value keeps its text.
  sortKey(value) {
    const cell = cellDocValue(value);
    if (isAbsent(cell) || cell.t === 'null') return null;
    if (NUMERIC.has(cell.t)) return Number((cell as { v: string }).v);
    if (cell.t === 'date') return cell.v;
    return previewText(cell);
  },
  filterText: (value) => plainText(cellDocValue(value)),
  clipboardText: (value) => plainText(cellDocValue(value)),
  insertText(value, t: T = tEn) {
    const cell = cellDocValue(value);
    return isAbsent(cell) ? '' : previewText(cell, undefined, t);
  },
  extraSetActions(column, t: T = tEn) {
    return column.name === '_id' ? [] : [{ id: 'remove-field', label: t('document.cell.removeField'), value: REMOVE_FIELD }];
  },
  // Empty stages '', which would turn a number, date or object field into a string.
  allowsEmpty(value, column) {
    const cell = cellDocValue(value);
    if (isAbsent(cell) || cell.t === 'null') return STRING_LIKE_COLUMNS.has(column.type);
    return cell.t === 'string';
  },
  // MongoDB's `{ field: null }` matches missing fields too, so both filter as IS NULL.
  isNull(value) {
    const cell = cellDocValue(value);
    return isAbsent(cell) || cell.t === 'null';
  },
  boolValue(value) {
    const cell = cellDocValue(value);
    return !isAbsent(cell) && cell.t === 'bool' ? cell.v : null;
  },
  isNumeric(value) {
    const cell = cellDocValue(value);
    return !isAbsent(cell) && NUMERIC.has(cell.t);
  },
  // Rows hold `_id` as a DocValue, never a bare string, so a string is a key
  // already: the `_id` text a staged change carries.
  rowKey: (value) => (typeof value === 'string' ? value : key(cellDocValue(value))),
};
