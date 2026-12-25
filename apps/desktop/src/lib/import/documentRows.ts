import type { ImportCell } from '@db/shared';
import type { ColumnDefinition } from '../../types';
import { convertScalar, DocEditError, scalarText, type ScalarType } from '../document/docEdit';
import { formatEditable } from '../document/docTree';
import { valueTypeForColumn, type InsertValueType } from '../document/documentInsert';
import { floatChangesNumber, isValidJson, significantDigits } from './convertCell';

/** `auto` reads each value on its own, by how it is written. `null` would discard the file's values. */
export type FieldType = 'auto' | Exclude<InsertValueType, 'null'>;

/** `source` is the index of the file column; dots in `path` nest the field inside objects. */
export interface DocumentField {
  source: number;
  path: string;
  type: FieldType;
}

export function defaultFields(columns: string[], known: ColumnDefinition[]): DocumentField[] {
  const byName = new Map(known.map((column) => [column.name, column]));
  return columns.map((path, source) => {
    const column = byName.get(path);
    const type = column ? valueTypeForColumn(column) : 'auto';
    // `string` is also the fallback for types with no editor of their own, such as `mixed`.
    const untyped = type === 'null' || (type === 'string' && column?.type !== 'string');
    return { source, path, type: untyped ? 'auto' : type };
  });
}

/** Fields by the first part of their path, in file order. */
type FieldTree = Map<string, FieldTree | DocumentField>;

function fieldTree(fields: DocumentField[]): FieldTree {
  const root: FieldTree = new Map();
  for (const field of fields) {
    const parts = field.path.split('.');
    if (parts.includes('')) throw new DocEditError('document.edit.emptyPathPart', { path: field.path });
    // `{ "$date": … }` would be read as Extended JSON and change the value's type.
    if (parts.some((part) => part.startsWith('$'))) {
      throw new DocEditError('document.edit.dollarPathPart', { path: field.path });
    }
    const key = parts.pop()!;
    let branch = root;
    for (const part of parts) {
      const next = branch.get(part) ?? new Map();
      if (!(next instanceof Map)) {
        throw new DocEditError('document.edit.notAnObject', { parent: next.path, column: field.path });
      }
      branch.set(part, next);
      branch = next;
    }
    const taken = branch.get(key);
    if (taken instanceof Map) {
      const inside = fields.find(({ path }) => path.startsWith(`${field.path}.`));
      throw new DocEditError('document.edit.notAnObject', { parent: field.path, column: inside?.path ?? '' });
    }
    if (taken) throw new DocEditError('document.edit.fieldTaken', { name: field.path });
    branch.set(key, field);
  }
  return root;
}

/** Why no document can hold these fields together, whatever the rows are. */
export function fieldPathIssue(fields: DocumentField[]): DocEditError | null {
  try {
    fieldTree(fields);
    return null;
  } catch (error) {
    if (error instanceof DocEditError) return error;
    throw error;
  }
}

const OBJECT_ID = /^[0-9a-f]{24}$/i;
const PLAIN_INTEGER = /^(?:0|-?[1-9]\d{0,18})$/;
const PLAIN_NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
const INT32_LIMIT = 2n ** 31n;
const INT64_LIMIT = 2n ** 63n;

function isExactDouble(text: string): boolean {
  const value = Number(text);
  return Number.isFinite(value) && significantDigits(value.toExponential()) === significantDigits(text);
}

function autoType(text: string, path: string): ScalarType {
  if (path === '_id') return OBJECT_ID.test(text) ? 'objectId' : 'string';
  if (text === 'true' || text === 'false') return 'bool';
  if (PLAIN_INTEGER.test(text)) {
    const value = BigInt(text);
    if (value >= -INT32_LIMIT && value < INT32_LIMIT) return 'int32';
    if (value >= -INT64_LIMIT && value < INT64_LIMIT) return 'int64';
    return 'string';
  }
  const decimal = /[.eE]/.test(text) && PLAIN_NUMBER.test(text);
  return decimal && isExactDouble(text) ? 'double' : 'string';
}

/** A cell as the file wrote it; `null` when it holds null or nothing. */
export function cellText(cell: ImportCell): string | null {
  if (cell === null) return null;
  if (typeof cell !== 'object') return String(cell);
  if ('number' in cell) return cell.number;
  return 'json' in cell ? cell.json : null;
}

/** `shown` is the value for a preview; the result is `null` when the document leaves the field out. */
function fieldValue(
  cell: ImportCell,
  { path, type: fieldType }: DocumentField,
  emptyAsNull: boolean
): { text: string; shown: string } | null {
  const raw = cellText(cell);
  if (raw === null || (raw === '' && emptyAsNull)) return null;
  const type = fieldType === 'auto' ? autoType(raw, path) : fieldType;
  const trimmed = raw.trim();
  // Rows that share a blank `_id` would collide; without one, each gets its own.
  if (trimmed === '' && (type !== 'string' || path === '_id')) return null;
  if (type === 'ejson') {
    // The text goes into the document as written, so anything but one JSON value could add fields.
    if (!isValidJson(trimmed)) throw new DocEditError('document.edit.enterJson');
    return { text: trimmed, shown: trimmed };
  }
  const value = convertScalar(raw, type);
  if (type === 'double' && floatChangesNumber(trimmed, 64)) throw new DocEditError('document.edit.doubleChanges');
  return { text: formatEditable(value), shown: scalarText(value) };
}

export interface DocumentRow {
  text: string;
  /** Values by field path, without the fields the document leaves out. */
  sample: Record<string, string>;
  errors: { source: number; error: DocEditError }[];
  /** The file column whose value is on a 1-based line of `text`, if one is. */
  sourceAt(line: number): number | undefined;
}

/** Reads rows into documents. Throws `DocEditError` when the fields cannot be in one document. */
export function documentReader(
  fields: DocumentField[],
  { emptyAsNull }: { emptyAsNull: boolean }
): (cells: ImportCell[]) => DocumentRow {
  const tree = fieldTree(fields);
  return (cells) => {
    const errors: DocumentRow['errors'] = [];
    const shown: [string, string][] = [];
    const written: { source: number; first: number; last: number }[] = [];
    let line = 1;
    const leaf = (field: DocumentField): string | null => {
      try {
        const value = fieldValue(cells[field.source], field, emptyAsNull);
        if (!value) return null;
        shown.push([field.path, value.shown]);
        const first = line;
        line += value.text.split('\n').length - 1;
        written.push({ source: field.source, first, last: line });
        return value.text;
      } catch (error) {
        if (!(error instanceof DocEditError)) throw error;
        errors.push({ source: field.source, error });
        return null;
      }
    };
    const object = (branch: FieldTree, indent: string): string | null => {
      const lines: string[] = [];
      for (const [key, node] of branch) {
        const before = line;
        line += 1;
        const text = node instanceof Map ? object(node, `${indent}  `) : leaf(node);
        if (text === null) line = before;
        else lines.push(`${indent}  ${JSON.stringify(key)}: ${text}`);
      }
      if (lines.length === 0) return null;
      line += 1;
      return `{\n${lines.join(',\n')}\n${indent}}`;
    };
    const text = object(tree, '') ?? '{}';
    return {
      text,
      sample: Object.fromEntries(shown),
      errors,
      sourceAt: (at) => written.find(({ first, last }) => first <= at && at <= last)?.source,
    };
  };
}

export function csvRowDocument(
  cells: ImportCell[],
  fields: DocumentField[],
  options: { emptyAsNull: boolean }
): string {
  const { text, errors } = documentReader(fields, options)(cells);
  if (errors.length > 0) throw errors[0].error;
  return text;
}
