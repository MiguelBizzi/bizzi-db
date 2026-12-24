import { describe, expect, test } from 'bun:test';
import type { CollectionSchema, DocValue, FieldSample } from '@db/shared';
import {
  applyFieldExpansion,
  bsonAlias,
  collectionTable as tableFor,
  fieldExpansion,
  fieldPath,
  fieldValue,
  filterColumns,
  filterTypes as typesFor,
  mergeSeenFields,
  NO_FIELDS_SEEN,
  type SeenFields,
} from './collectionTable';
import { canSetNull } from '../tableCellActions';
import { MISSING_FIELD } from './documentCellCodec';
import { applyCells } from './documentPlan';

const collection: CollectionSchema = {
  id: 'shop.users',
  database: 'shop',
  name: 'users',
  kind: 'collection',
  capped: false,
  documentCount: 3,
  indexes: [],
};

const oid = (n: number): DocValue => ({ t: 'objectId', v: String(n).padStart(24, '0') });
const doc = (...entries: [string, DocValue][]): DocValue => ({ t: 'object', entries });
const str = (v: string): DocValue => ({ t: 'string', v });
const int = (v: string): DocValue => ({ t: 'int32', v });

const seenOf = (pages: DocValue[][]): SeenFields => pages.reduce(mergeSeenFields, NO_FIELDS_SEEN);
/** The table after loading `pages` in order, with the last one on screen. */
const collectionTable = (c: CollectionSchema, pages: DocValue[][], s: FieldSample | null) =>
  tableFor(c, seenOf(pages), pages.at(-1) ?? [], s);
const filterTypes = (
  table: ReturnType<typeof collectionTable>['table'],
  s: FieldSample | null,
  pages: DocValue[][],
) => typesFor(table, s, seenOf(pages));

const sample: FieldSample = {
  sampled: 10,
  fields: [
    { path: '_id', types: [['objectId', 10]], presentIn: 10 },
    { path: 'address', types: [['object', 6]], presentIn: 6 },
    { path: 'address.city', types: [['string', 6]], presentIn: 6 },
    { path: 'tags', types: [['array', 4]], presentIn: 4 },
    { path: 'tags[]', types: [['string', 4]], presentIn: 4 },
    { path: 'items[].sku', types: [['string', 2], ['int', 1]], presentIn: 2 },
    { path: 'nickname', types: [['string', 1]], presentIn: 1 },
  ],
};

describe('collectionTable', () => {
  test('columns union across pages keeps _id first', () => {
    const pages = [
      [doc(['name', str('Ada')], ['_id', oid(1)])],
      [doc(['_id', oid(2)], ['age', int('30')]), doc(['_id', oid(3)], ['name', str('Grace')])],
    ];
    const { table, rows } = collectionTable(collection, pages, sample);
    expect(table.columns.map((c) => c.name)).toEqual(['_id', 'name', 'age', 'address', 'tags', 'nickname']);
    expect(table.columns[0]).toMatchObject({ name: '_id', type: 'objectId', isPrimary: true });
    expect(table.columns.slice(1).every((c) => c.isNullable === true && !c.isPrimary)).toBe(true);
    expect(table.columns.find((c) => c.name === 'address')?.type).toBe('object');
    expect(table).toMatchObject({ id: 'shop.users', name: 'users', schema: 'shop', isView: false });
    // Rows are the page on screen: the last one loaded.
    expect(rows).toEqual([
      { _id: oid(2), name: MISSING_FIELD, age: int('30'), address: MISSING_FIELD, tags: MISSING_FIELD, nickname: MISSING_FIELD },
      { _id: oid(3), name: str('Grace'), age: MISSING_FIELD, address: MISSING_FIELD, tags: MISSING_FIELD, nickname: MISSING_FIELD },
    ]);
  });

  test('Set NULL is offered on every field but _id', () => {
    const { table } = collectionTable(collection, [[doc(['_id', oid(1)], ['name', str('Ada')])]], null);
    const editable = { isView: false, isPendingDelete: false };
    expect(table.columns.map((c) => canSetNull(c, editable))).toEqual([false, true]);
  });

  test('a collection with nothing loaded still has _id', () => {
    const { table, rows } = collectionTable(collection, [], null);
    expect(table.columns.map((c) => c.name)).toEqual(['_id']);
    expect(rows).toEqual([]);
  });

  test('views and time series are read-only', () => {
    expect(collectionTable({ ...collection, kind: 'view' }, [], null).table.isView).toBe(true);
    expect(collectionTable({ ...collection, kind: 'timeseries' }, [], null).table.isView).toBe(true);
  });

  test('mixed column type', () => {
    const pages = [
      [
        doc(['_id', oid(1)], ['price', int('5')], ['code', str('a')], ['note', { t: 'null' }]),
        doc(['_id', oid(2)], ['price', str('9.99')], ['code', { t: 'null' }], ['note', { t: 'null' }]),
      ],
    ];
    const types = Object.fromEntries(collectionTable(collection, pages, null).table.columns.map((c) => [c.name, c.type]));
    expect(types.price).toBe('mixed');
    // Null does not decide a column's type, so a null cell in a string column edits as a string.
    expect(types.code).toBe('string');
    expect(types.note).toBe('null');
  });

  test('bsonAlias names every value the way $type does', () => {
    expect(bsonAlias(int('1'))).toBe('int');
    expect(bsonAlias({ t: 'int64', v: '1' })).toBe('long');
    expect(bsonAlias({ t: 'decimal128', v: '1' })).toBe('decimal');
    expect(bsonAlias({ t: 'binary', subtype: 0, base64: '' })).toBe('binData');
    expect(bsonAlias({ t: 'other', ejson: '{"$code": "x"}' })).toBe('javascript');
    expect(bsonAlias({ t: 'other', ejson: '{"$symbol": "x"}' })).toBe('symbol');
  });
});

describe('filter bar columns and types', () => {
  test('filter columns include nested paths', () => {
    const { table } = collectionTable(collection, [[doc(['_id', oid(1)], ['name', str('Ada')])]], sample);
    const columns = filterColumns(table, sample);
    expect(columns.map((c) => c.name)).toEqual([
      '_id',
      'name',
      'address',
      'tags',
      'nickname',
      'address.city',
      'items.sku',
    ]);
    expect(columns.find((c) => c.name === 'address.city')?.type).toBe('string');
    expect(columns.find((c) => c.name === 'items.sku')?.type).toBe('mixed');
  });

  test('filter types from sampler and pages', () => {
    const pages = [
      [doc(['_id', oid(1)], ['price', int('5')], ['tags', { t: 'array', items: [str('a'), int('1')] }])],
      [doc(['_id', oid(2)], ['price', { t: 'double', v: '9.5' }])],
    ];
    const { table } = collectionTable(collection, pages, sample);
    const types = filterTypes(table, sample, pages);
    expect(types._id).toEqual(['objectId']);
    expect(types.price).toEqual(['int', 'double']);
    // Array element types count, as MongoDB matches a scalar against each element.
    expect(types.tags).toEqual(['array', 'string', 'int']);
    expect(types['address.city']).toEqual(['string']);
    expect(types['items.sku']).toEqual(['string', 'int']);
    expect(types.address).toEqual(['object']);
  });
});

describe('mergeSeenFields', () => {
  const page = [
    doc(['_id', oid(1)], ['price', int('5')], ['tags', { t: 'array', items: [str('a')] }]),
    doc(['_id', oid(2)], ['note', { t: 'null' }]),
  ];

  test('reloading the same documents changes nothing, so no column drifts to mixed', () => {
    const once = mergeSeenFields(NO_FIELDS_SEEN, page);
    let again = once;
    for (let i = 0; i < 5; i++) again = mergeSeenFields(again, page);
    expect(again).toBe(once);
    const types = Object.fromEntries(tableFor(collection, again, page, null).table.columns.map((c) => [c.name, c.type]));
    expect(types).toEqual({ _id: 'objectId', price: 'int', tags: 'array', note: 'null' });
  });

  test('a field seen only on an earlier page keeps its column and filter types', () => {
    const later = [doc(['_id', oid(3)], ['price', int('7')])];
    const seen = mergeSeenFields(mergeSeenFields(NO_FIELDS_SEEN, page), later);
    const { table, rows } = tableFor(collection, seen, later, null);
    expect(table.columns.map((c) => c.name)).toEqual(['_id', 'price', 'tags', 'note']);
    expect(rows).toHaveLength(1);
    expect(typesFor(table, null, seen).tags).toEqual(['array', 'string']);
  });

  test('the documents on screen count even when not merged yet', () => {
    const { table } = tableFor(collection, NO_FIELDS_SEEN, page, null);
    expect(table.columns.map((c) => c.name)).toEqual(['_id', 'price', 'tags', 'note']);
  });
});

describe('Expand Field', () => {
  const obj = doc;
  const address = (...entries: [string, DocValue][]) => ['address', obj(...entries)] as [string, DocValue];
  const page = [
    doc(['_id', oid(1)], ['name', str('Ada')], address(['street', str('Main')], ['city', str('Lisbon')]), ['age', int('36')]),
    doc(['_id', oid(2)], ['name', str('Grace')], ['age', int('40')]),
    doc(['_id', oid(3)], address(['city', str('Porto')], ['zip', int('4000')])),
  ];
  const names = (t: { table: { columns: { name: string }[] } }) => t.table.columns.map((c) => c.name);

  test('nothing expanded keeps the object column', () => {
    const built = tableFor(collection, NO_FIELDS_SEEN, page, null);
    expect(names(built)).toEqual(['_id', 'name', 'address', 'age']);
    expect([...built.expandable]).toEqual(['address']);
  });

  test('an expanded object is replaced in place by its fields, missing where a document lacks them', () => {
    const built = tableFor(collection, NO_FIELDS_SEEN, page, null, new Set(['address']));
    expect(names(built)).toEqual(['_id', 'name', 'address.street', 'address.city', 'address.zip', 'age']);
    expect(built.table.columns.find((c) => c.name === 'address.zip')).toEqual({ name: 'address.zip', type: 'int', isNullable: true });
    expect(built.rows.map((row) => row['address.city'])).toEqual([str('Lisbon'), MISSING_FIELD, str('Porto')]);
    expect(built.rows.map((row) => row['address.zip'])).toEqual([MISSING_FIELD, MISSING_FIELD, int('4000')]);
    expect(built.rows[0].address).toBeUndefined();
    // Insert and Clone Row describe whole documents, so they keep the top-level fields.
    expect(built.topColumns.map((c) => c.name)).toEqual(['_id', 'name', 'address', 'age']);
  });

  test('names the columns that are paths into a field, not a top-level key with a dot', () => {
    const dotted = [...page, doc(['_id', oid(4)], ['a.b', int('1')])];
    const built = tableFor(collection, NO_FIELDS_SEEN, dotted, null, new Set(['address']));
    expect(names(built)).toContain('a.b');
    expect([...built.nested]).toEqual(['address.street', 'address.city', 'address.zip']);
    expect([...tableFor(collection, NO_FIELDS_SEEN, dotted, null).nested]).toEqual([]);
  });

  test('fields only the sample has seen become columns too', () => {
    const built = tableFor(collection, NO_FIELDS_SEEN, [doc(['_id', oid(1)])], sample, new Set(['address']));
    expect(names(built)).toEqual(['_id', 'address.city', 'tags', 'nickname']);
    expect(built.table.columns.find((c) => c.name === 'address.city')?.type).toBe('string');
  });

  test('an expanded child that is an object expands too', () => {
    const nested = [doc(['_id', oid(1)], address(['geo', obj(['lat', int('1')], ['lng', int('2')])], ['city', str('Lisbon')]))];
    const one = tableFor(collection, NO_FIELDS_SEEN, nested, null, new Set(['address']));
    expect(names(one)).toEqual(['_id', 'address.geo', 'address.city']);
    expect([...one.expandable]).toEqual(['address.geo']);
    const both = tableFor(collection, NO_FIELDS_SEEN, nested, null, new Set(['address', 'address.geo']));
    expect(names(both)).toEqual(['_id', 'address.geo.lat', 'address.geo.lng', 'address.city']);
    expect(both.rows[0]['address.geo.lng']).toEqual(int('2'));
  });

  test('a field holding an object in some documents and a string in others still expands', () => {
    const mixed = [...page, doc(['_id', oid(4)], ['address', str('somewhere')])];
    const built = tableFor(collection, NO_FIELDS_SEEN, mixed, null, new Set(['address']));
    expect(names(built)).toContain('address.city');
    expect(built.rows[3]['address.city']).toBe(MISSING_FIELD);
  });

  test('odd keys: a literal top-level "a.b" keeps its one column, and the object a never adds another', () => {
    const odd = [
      doc(['_id', oid(1)], ['t', int('1')], ['a.b', int('3')], ['a', obj(['b', int('7')], ['c', int('8')])], ['', int('4')]),
    ];
    const built = tableFor(collection, NO_FIELDS_SEEN, odd, null, new Set(['a']));
    expect(names(built)).toEqual(['_id', 't', 'a.b', 'a.c', '']);
    expect(built.rows[0]['a.b']).toEqual(int('3'));
    expect(built.rows[0]['a.c']).toEqual(int('8'));
    expect(built.rows[0].t).toEqual(int('1'));
    expect(built.rows[0]['']).toEqual(int('4'));
  });

  test('an object whose own keys contain a dot cannot expand, since its paths would be ambiguous', () => {
    const dotted = [doc(['_id', oid(1)], ['a', obj(['x.y', int('1')])])];
    const built = tableFor(collection, NO_FIELDS_SEEN, dotted, null, new Set(['a']));
    expect(names(built)).toEqual(['_id', 'a']);
    expect([...built.expandable]).toEqual([]);
  });

  test('an object with an empty key cannot expand, since `address.` would read as a top-level name', () => {
    const empty = [doc(['_id', oid(1)], ['address', obj(['', int('1')], ['city', str('Lisbon')])])];
    const built = tableFor(collection, NO_FIELDS_SEEN, empty, null, new Set(['address']));
    expect(names(built)).toEqual(['_id', 'address']);
    expect([...built.expandable]).toEqual([]);
    const edited = obj(['', int('2')], ['city', str('Lisbon')]);
    const update = { rowId: 'r', primaryKeyValue: 'r', columnName: 'address', oldValue: MISSING_FIELD, newValue: edited };
    expect(applyCells(empty[0], [update])).toEqual(doc(['_id', oid(1)], ['address', edited]));
  });

  test('a literal dotted key holding an object cannot expand', () => {
    const literal = [doc(['_id', oid(1)], ['a.b', obj(['c', int('1')])])];
    const built = tableFor(collection, NO_FIELDS_SEEN, literal, null, new Set(['a.b']));
    expect(names(built)).toEqual(['_id', 'a.b']);
    expect([...built.expandable]).toEqual([]);
  });

  test('fieldValue reads a literal key first, then the nested path', () => {
    const d = doc(['a.b', int('3')], ['a', obj(['b', int('7')])], ['x', obj(['y', obj(['z', int('9')])])]);
    expect(fieldValue(d, 'a.b')).toEqual(int('3'));
    expect(fieldValue(d, 'x.y.z')).toEqual(int('9'));
    expect(fieldValue(d, 'x.q')).toBe(MISSING_FIELD);
    expect(fieldValue(doc(['a', str('s')]), 'a.b')).toBe(MISSING_FIELD);
  });
});

describe('fieldExpansion', () => {
  const expandable = new Set(['address', 'address.geo']);

  test('an expandable collapsed field expands', () => {
    expect(fieldExpansion(new Set(), 'address', expandable)).toEqual({ kind: 'expand', field: 'address' });
  });

  test('a child of an expanded field collapses its nearest expanded parent', () => {
    expect(fieldExpansion(new Set(['address']), 'address.city', expandable)).toEqual({ kind: 'collapse', field: 'address' });
    expect(fieldExpansion(new Set(['address', 'address.geo']), 'address.geo.lat', expandable)).toEqual({
      kind: 'collapse',
      field: 'address.geo',
    });
  });

  test('an expandable child expands before its parent collapses', () => {
    expect(fieldExpansion(new Set(['address']), 'address.geo', expandable)).toEqual({ kind: 'expand', field: 'address.geo' });
  });

  test('pressing it again on the field just expanded collapses it, though its column is gone', () => {
    expect(fieldExpansion(new Set(['address']), 'address', expandable)).toEqual({ kind: 'collapse', field: 'address' });
  });

  test('a literal top-level "a.b" is not inside the expanded object a', () => {
    expect(fieldExpansion(new Set(['a']), 'a.b', new Set(), new Set(['_id', 'a.b', 'a']))).toBeNull();
    expect(fieldExpansion(new Set(['a']), 'a.c', new Set(), new Set(['_id', 'a.b', 'a']))).toEqual({ kind: 'collapse', field: 'a' });
  });

  test('a plain field offers nothing', () => {
    expect(fieldExpansion(new Set(), 'name', expandable)).toBeNull();
    expect(fieldExpansion(new Set(['address']), null, expandable)).toBeNull();
    // A top-level key that merely starts like an expanded field is not its child.
    expect(fieldExpansion(new Set(['address']), 'addressBook', expandable)).toBeNull();
  });

  test('applying a collapse also drops the expanded fields inside it', () => {
    const expanded = new Set(['address', 'address.geo', 'other']);
    expect([...applyFieldExpansion(expanded, { kind: 'collapse', field: 'address' })]).toEqual(['other']);
    expect([...applyFieldExpansion(new Set(), { kind: 'expand', field: 'address' })]).toEqual(['address']);
  });
});

describe('fieldPath', () => {
  test('a name with an empty segment is a literal key, never a path', () => {
    const plain = doc(['_id', oid(1)]);
    for (const name of ['.x', 'x.', 'a..b', '.', '']) expect(fieldPath(plain, name)).toEqual([name]);
    expect(fieldPath(plain, 'a.b')).toEqual(['a', 'b']);
  });
});

describe('a dotted column across documents', () => {
  const literal = doc(['_id', oid(1)], ['a.b', int('1')]);
  const nested = doc(['_id', oid(2)], ['a', doc(['b', int('7')])]);
  const neither = doc(['_id', oid(3)], ['name', str('x')]);

  test('a document without the literal key shows its nested value in the column', () => {
    const { rows } = tableFor(collection, NO_FIELDS_SEEN, [literal, nested, neither], null);
    expect(rows.map((row) => row['a.b'])).toEqual([int('1'), int('7'), MISSING_FIELD]);
  });

  test('applying the column writes nested where the document has no literal key', () => {
    const update = (value: DocValue) => ({ rowId: 'r', primaryKeyValue: 'r', columnName: 'a.b', oldValue: MISSING_FIELD, newValue: value });
    expect(applyCells(literal, [update(int('2'))])).toEqual(doc(['_id', oid(1)], ['a.b', int('2')]));
    expect(applyCells(nested, [update(int('8'))])).toEqual(doc(['_id', oid(2)], ['a', doc(['b', int('8')])]));
    expect(applyCells(neither, [update(int('9'))])).toEqual(doc(['_id', oid(3)], ['name', str('x')], ['a', doc(['b', int('9')])]));
  });
});
