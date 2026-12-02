import { describe, expect, test } from 'bun:test';
import type { CollectionSchema, DocValue, FieldSample } from '@db/shared';
import {
  bsonAlias,
  collectionTable as tableFor,
  filterColumns,
  filterTypes as typesFor,
  mergeSeenFields,
  NO_FIELDS_SEEN,
  type SeenFields,
} from './collectionTable';
import { canSetNull } from '../tableCellActions';
import { MISSING_FIELD } from './documentCellCodec';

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
