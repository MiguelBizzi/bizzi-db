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
 * The key path a dotted column name stands for in `doc`. A literal top-level
 * key wins, so a document with a key named `a.b` keeps reading and writing
 * that key; otherwise the name is a path into nested objects, as MongoDB reads
 * `address.city`.
 */
export function fieldPath(doc: DocValue, name: string): string[] {
  if (!name.includes('.') || topLevelFields(doc).some(([key]) => key === name)) return [name];
  const path = name.split('.');
  // `.x` or `a..b` can only be a literal key: no path step is ever named "".
  return path.includes('') ? [name] : path;
}

function valueAt(doc: DocValue, name: string): DocValue | undefined {
  let value: DocValue | undefined = doc;
  for (const key of fieldPath(doc, name)) {
    value = value?.t === 'object' ? value.entries.find(([k]) => k === key)?.[1] : undefined;
  }
  return value;
}

/** The value a column shows for `doc`; `MISSING_FIELD` when the document has no such field. */
export function fieldValue(doc: DocValue, name: string): DocValue | typeof MISSING_FIELD {
  return valueAt(doc, name) ?? MISSING_FIELD;
}

interface Expansion {
  /** Literal top-level keys; a child whose dotted name is one of them gets no column of its own. */
  topLevel: ReadonlySet<string>;
  documents: readonly DocValue[];
  sample: FieldSample | null;
}

function loadedObjects(name: string, { documents }: Expansion): DocValue[] {
  const out: DocValue[] = [];
  for (const doc of documents) {
    const value = valueAt(doc, name);
    if (value?.t === 'object') out.push(value);
  }
  return out;
}

function sampledChildren(name: string, sample: FieldSample | null): Map<string, string[]> {
  const prefix = `${name}.`;
  return sampleAliases(sample, (path) => {
    if (!path.startsWith(prefix) || path.includes('[]')) return false;
    return !path.slice(prefix.length).includes('.');
  });
}

/**
 * A column can expand when it has held an object and every path into it is
 * unambiguous: a literal dotted key, or an object with a dotted or empty key
 * of its own, would split into the wrong path when read or written.
 */
function canExpand(name: string, aliases: readonly string[] | undefined, ctx: Expansion): boolean {
  if (name.includes('.') && ctx.topLevel.has(name)) return false;
  const objects = loadedObjects(name, ctx);
  if (objects.some((object) => topLevelFields(object).some(([key]) => key === '' || key.includes('.')))) return false;
  return objects.length > 0 || Boolean(aliases?.includes('object'));
}

function childFields(name: string, ctx: Expansion): { name: string; aliases: string[] }[] {
  const children = new Map<string, string[]>();
  for (const object of loadedObjects(name, ctx)) {
    for (const [key, value] of topLevelFields(object)) addTo(children, `${name}.${key}`, bsonAlias(value));
  }
  for (const [path, aliases] of sampledChildren(name, ctx.sample)) {
    if (children.has(path)) continue;
    children.set(path, [...aliases]);
  }
  return [...children]
    .filter(([path]) => !ctx.topLevel.has(path))
    .map(([path, aliases]) => ({ name: path, aliases }));
}

const columnFor = (name: string, aliases: readonly string[] | undefined): ColumnDefinition =>
  name === '_id'
    ? { name, type: columnType(aliases), isPrimary: true, isNullable: false }
    : { name, type: columnType(aliases), isNullable: true };

/**
 * The grid's view of a collection. Columns are every top-level field in
 * `seen`, in `documents` and in the sample, so a column never disappears
 * because the current page lacks it. Rows are `documents`, the page on screen.
 *
 * Each `expanded` field that holds an object is replaced, in place, by a
 * column per field inside it (from `documents` and the sample), named by its
 * dotted path. `topColumns` are the columns with nothing expanded,
 * `expandable` names the shown columns that can expand, and `nested` the ones
 * whose name is such a path rather than one key.
 */
export function collectionTable(
  collection: CollectionSchema,
  seen: SeenFields,
  documents: DocValue[],
  sample: FieldSample | null,
  expanded: ReadonlySet<string> = new Set(),
): { table: TableSchema; rows: Record<string, unknown>[]; topColumns: ColumnDefinition[]; expandable: ReadonlySet<string>; nested: ReadonlySet<string> } {
  const all = mergeSeenFields(seen, documents);
  const names = ['_id', ...all.names.filter((name) => name !== '_id')];
  const sampled = sampleAliases(sample, isTopLevel);
  for (const name of sampled.keys()) {
    if (!names.includes(name)) names.push(name);
  }

  const topColumns = names.map((name) => columnFor(name, all.values[name] ?? sampled.get(name)));
  const ctx: Expansion = { topLevel: new Set(names), documents, sample };
  const expandable = new Set<string>();
  const shown = (name: string, aliases: readonly string[] | undefined): ColumnDefinition[] => {
    if (!canExpand(name, aliases, ctx)) return [columnFor(name, aliases)];
    const children = expanded.has(name) ? childFields(name, ctx) : [];
    if (children.length === 0) {
      expandable.add(name);
      return [columnFor(name, aliases)];
    }
    return children.flatMap((child) => shown(child.name, child.aliases));
  };
  // `_id` keys the rows, so it never expands.
  const columns = names.flatMap((name, i) =>
    name === '_id' ? [topColumns[i]] : shown(name, all.values[name] ?? sampled.get(name)),
  );

  const rows = documents.map((doc) => {
    const row: Record<string, unknown> = {};
    for (const { name } of columns) row[name] = fieldValue(doc, name);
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
  const nested = new Set(columns.map(({ name }) => name).filter((name) => !ctx.topLevel.has(name)));
  return { table, rows, topColumns, expandable, nested };
}

export type FieldExpansion = { kind: 'expand' | 'collapse'; field: string };

/**
 * What Expand or Collapse Field does on `column`: collapse it when it is
 * expanded (its column is gone, but the grid's active cell still names it),
 * expand it when it can, or else collapse the nearest expanded field it sits
 * inside. A literal top-level key (in `topLevel`) is inside no field.
 */
export function fieldExpansion(
  expanded: ReadonlySet<string>,
  column: string | null,
  expandable: ReadonlySet<string>,
  topLevel: ReadonlySet<string> = new Set(),
): FieldExpansion | null {
  if (column === null) return null;
  if (expanded.has(column)) return { kind: 'collapse', field: column };
  if (expandable.has(column)) return { kind: 'expand', field: column };
  if (topLevel.has(column)) return null;
  let parent: string | null = null;
  for (const field of expanded) {
    if (column.startsWith(`${field}.`) && (parent === null || field.length > parent.length)) parent = field;
  }
  return parent === null ? null : { kind: 'collapse', field: parent };
}

export function applyFieldExpansion(expanded: ReadonlySet<string>, action: FieldExpansion): ReadonlySet<string> {
  if (action.kind === 'expand') return new Set([...expanded, action.field]);
  return new Set([...expanded].filter((field) => field !== action.field && !field.startsWith(`${action.field}.`)));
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
