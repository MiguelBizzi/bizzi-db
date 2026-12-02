import type { CollectionSchema, ColumnDefinition, DocValue, FieldSample, TableSchema } from '@db/shared';
import { collectionWritable } from './collectionView';
import { MISSING_FIELD } from './documentCellCodec';

const ALIASES: Record<Exclude<DocValue['t'], 'other'>, string> = {
  null: 'null',
  bool: 'bool',
  int32: 'int',
  int64: 'long',
  double: 'double',
  decimal128: 'decimal',
  string: 'string',
  objectId: 'objectId',
  date: 'date',
  binary: 'binData',
  timestamp: 'timestamp',
  regex: 'regex',
  object: 'object',
  array: 'array',
  minKey: 'minKey',
  maxKey: 'maxKey',
  undefined: 'undefined',
};

const OTHER_ALIASES: Record<string, string> = {
  $code: 'javascript',
  $symbol: 'symbol',
  $dbPointer: 'dbPointer',
  $date: 'date',
};

/** The `$type` alias of a value, as the field sampler reports it. */
export function bsonAlias(v: DocValue): string {
  if (v.t !== 'other') return ALIASES[v.t];
  const key = /^\{\s*"(\$[A-Za-z]+)"/.exec(v.ejson)?.[1];
  if (key === '$code' && v.ejson.includes('"$scope"')) return 'javascriptWithScope';
  return (key && OTHER_ALIASES[key]) || 'other';
}

/** The sampler writes array elements as `tags[]` and `items[].sku`; MongoDB filters them as `tags`, `items.sku`. */
const filterPath = (samplePath: string) => samplePath.replaceAll('[]', '');
const isTopLevel = (samplePath: string) => !samplePath.includes('.') && !samplePath.includes('[]');

function topLevelFields(doc: DocValue): [string, DocValue][] {
  return doc.t === 'object' ? doc.entries : [];
}

function addTo(map: Map<string, string[]>, name: string, alias: string) {
  const list = map.get(name);
  if (!list) map.set(name, [alias]);
  else if (!list.includes(alias)) list.push(alias);
}

/**
 * Null does not decide the type, so a column of strings with some nulls is
 * still `string` and a null cell in it edits as a string.
 */
function columnType(aliases: readonly string[] | undefined): string {
  const typed = (aliases ?? []).filter((alias) => alias !== 'null');
  if (typed.length === 1) return typed[0];
  if (typed.length === 0 && aliases?.includes('null')) return 'null';
  return 'mixed';
}

function sampleAliases(sample: FieldSample | null, matches: (path: string) => boolean): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const field of sample?.fields ?? []) {
    if (!matches(field.path)) continue;
    for (const [alias] of field.types) addTo(out, filterPath(field.path), alias);
  }
  return out;
}

/**
 * The document a grid row was built from. The row's own keys cannot stand in
 * for it: JavaScript lists integer-like keys (`"10"`, `"2"`) first and columns
 * follow every loaded page, so their order is not the document's, and the
 * replace guard compares field order. A non-enumerable symbol stays out of
 * the grid's `Object.keys` and out of row equality in tests; a `{ ...row }`
 * copy drops it.
 */
export const ROW_DOCUMENT: unique symbol = Symbol('rowDocument');

/** The row's document, or one rebuilt from its cells (in column order) for a copied row. */
export function rowDocument(row: Record<string, unknown>): DocValue {
  const doc = (row as Record<symbol, unknown>)[ROW_DOCUMENT] as DocValue | undefined;
  if (doc) return doc;
  const entries: [string, DocValue][] = [];
  for (const [name, value] of Object.entries(row)) {
    if (value !== MISSING_FIELD) entries.push([name, value as DocValue]);
  }
  return { t: 'object', entries };
}

/**
 * What the loaded pages have shown of a collection, kept in place of the
 * pages themselves so a long paging session holds one page of documents.
 */
export interface SeenFields {
  /** Top-level field names, first seen first. */
  names: string[];
  /** The `$type` aliases each top-level field has held. */
  values: Record<string, string[]>;
  /** `values` plus array element aliases, which a filter condition also matches. */
  matches: Record<string, string[]>;
}

export const NO_FIELDS_SEEN: SeenFields = Object.freeze({ names: [], values: {}, matches: {} }) as SeenFields;

/** `seen` with `documents` folded in; the same object when they add nothing, so a reload re-renders nothing. */
export function mergeSeenFields(seen: SeenFields, documents: readonly DocValue[]): SeenFields {
  let next: SeenFields | null = null;
  const add = (key: 'values' | 'matches', name: string, alias: string) => {
    const current = (next ?? seen)[key][name];
    if (current?.includes(alias)) return;
    next ??= { names: [...seen.names], values: { ...seen.values }, matches: { ...seen.matches } };
    next[key] = { ...next[key], [name]: [...(current ?? []), alias] };
  };
  for (const doc of documents) {
    for (const [name, value] of topLevelFields(doc)) {
      if (!(next ?? seen).names.includes(name)) {
        next ??= { names: [...seen.names], values: { ...seen.values }, matches: { ...seen.matches } };
        next.names.push(name);
      }
      const alias = bsonAlias(value);
      add('values', name, alias);
      add('matches', name, alias);
      if (value.t === 'array') for (const item of value.items) add('matches', name, bsonAlias(item));
    }
  }
  return next ?? seen;
}

/**
 * The grid's view of a collection. Columns are every top-level field in
 * `seen`, in `documents` and in the sample, so a column never disappears
 * because the current page lacks it. Rows are `documents`, the page on screen.
 */
export function collectionTable(
  collection: CollectionSchema,
  seen: SeenFields,
  documents: DocValue[],
  sample: FieldSample | null
): { table: TableSchema; rows: Record<string, unknown>[] } {
  const all = mergeSeenFields(seen, documents);
  const names = ['_id', ...all.names.filter((name) => name !== '_id')];
  const sampled = sampleAliases(sample, isTopLevel);
  for (const name of sampled.keys()) {
    if (!names.includes(name)) names.push(name);
  }

  const columns: ColumnDefinition[] = names.map((name) => {
    const type = columnType(all.values[name] ?? sampled.get(name));
    return name === '_id' ? { name, type, isPrimary: true, isNullable: false } : { name, type, isNullable: true };
  });

  const rows = documents.map((doc) => {
    const fields = topLevelFields(doc);
    const row: Record<string, unknown> = {};
    for (const name of names) row[name] = fields.find(([key]) => key === name)?.[1] ?? MISSING_FIELD;
    Object.defineProperty(row, ROW_DOCUMENT, { value: doc });
    return row;
  });

  const table: TableSchema = {
    id: collection.id,
    name: collection.name,
    schema: collection.database,
    rowCount: collection.documentCount ?? documents.length,
    sizeMb: collection.sizeMb ?? 0,
    tags: [],
    columns,
    indexes: [],
    createdAt: '',
    updatedAt: '',
    isView: !collectionWritable(collection),
  };
  return { table, rows };
}

/** Columns the filter bar offers: the table's plus nested paths from the sample (`address.city`). */
export function filterColumns(table: TableSchema, sample: FieldSample | null): ColumnDefinition[] {
  const names = new Set(table.columns.map((column) => column.name));
  const nested = sampleAliases(sample, (path) => filterPath(path).includes('.'));
  const extra: ColumnDefinition[] = [];
  for (const [name, aliases] of nested) {
    if (names.has(name)) continue;
    extra.push({ name, type: columnType(aliases), isNullable: true });
  }
  return [...table.columns, ...extra];
}

/**
 * The BSON types each filterable field has held, for typing filter values on
 * the server. Array element types are included, since MongoDB matches a
 * scalar condition against each element.
 */
export function filterTypes(
  table: TableSchema,
  sample: FieldSample | null,
  seen: SeenFields
): Record<string, string[]> {
  const types = new Map<string, string[]>();
  for (const name of seen.names) {
    for (const alias of seen.matches[name] ?? []) addTo(types, name, alias);
  }
  for (const [name, aliases] of sampleAliases(sample, () => true)) {
    for (const alias of aliases) addTo(types, name, alias);
  }
  const fields = new Set(filterColumns(table, sample).map((column) => column.name));
  const out: Record<string, string[]> = {};
  for (const [name, aliases] of types) {
    if (fields.has(name)) out[name] = aliases;
  }
  return out;
}
