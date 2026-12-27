import { describe, expect, test } from 'bun:test';
import type { CollectionSchema, DatabaseSchema, PendingImport, TableSchema } from '../../types';
import { emptyPending, flattenPending, stageTableAction } from '../pendingChanges';
import { stageImport } from '../pendingImport';
import { importedCounts, withImportedCounts } from './importedCounts';

const table = (name: string, rowCount: number) =>
  ({ id: `public.${name}`, name, schema: 'public', rowCount, sizeMb: 1, columns: [], indexes: [], tags: [] }) as unknown as TableSchema;
const collection = (name: string, documentCount: number | null): CollectionSchema => ({
  id: `shop.${name}`,
  database: 'shop',
  name,
  kind: 'collection',
  capped: false,
  indexes: [],
  documentCount,
});
const schema = (tables: TableSchema[], collections?: CollectionSchema[]) =>
  ({ id: 'c1', tables, collections }) as DatabaseSchema;
const rows = (after: DatabaseSchema) => after.tables.map((entry) => entry.rowCount);
const inserted = (count: number, emptied = false) => ({ inserted: count, emptied });

describe('withImportedCounts', () => {
  test('a count grows by the rows of the import and the others stay', () => {
    const before = schema([table('a', 2), table('b', 7)]);
    const after = withImportedCounts(before, before, { 'public.a': inserted(3) });
    expect(rows(after)).toEqual([5, 7]);
    expect(after.tables[1]).toBe(before.tables[1]);
    expect(rows(before)).toEqual([2, 7]);
  });

  test('starts from 0 when the table was emptied, also when nothing came after', () => {
    const before = schema([table('a', 100), table('b', 100)]);
    const counts = { 'public.a': inserted(3, true), 'public.b': inserted(0, true) };
    expect(rows(withImportedCounts(before, before, counts))).toEqual([3, 0]);
  });

  test('an unknown count stays unknown unless the table was emptied', () => {
    const before = schema([table('a', -1), table('b', -1)]);
    const counts = { 'public.a': inserted(3), 'public.b': inserted(3, true) };
    expect(rows(withImportedCounts(before, before, counts))).toEqual([-1, 3]);
  });

  test('a reload that still has the old count is corrected, and a newer count is kept', () => {
    const before = schema([table('a', 0), table('b', 4)]);
    const reloaded = schema([table('a', 0), table('b', 6)]);
    const counts = { 'public.a': inserted(3), 'public.b': inserted(3) };
    const after = withImportedCounts(reloaded, before, counts);
    expect(rows(after)).toEqual([3, 6]);
    expect(rows(withImportedCounts(after, before, counts))).toEqual([3, 6]);
  });

  test('collections count documents the same way', () => {
    const before = schema([], [collection('a', 5), collection('b', null), collection('c', 9)]);
    const counts = { 'shop.a': inserted(2), 'shop.b': inserted(2), 'shop.c': inserted(2, true) };
    const after = withImportedCounts(before, before, counts);
    expect(after.collections?.map((entry) => entry.documentCount)).toEqual([7, null, 2]);
  });
});

describe('importedCounts', () => {
  const item = (id: string, rowCount: number): PendingImport => ({
    id,
    fileName: 'a.csv',
    rowCount,
    columns: ['a'],
    sample: [],
    payload: { kind: 'sql', statements: ['INSERT'], identityInsert: false },
  });
  const [a, b, c] = [table('a', 0), table('b', 0), table('c', 0)];
  const bundles = flattenPending(
    {
      [a.id]: stageImport(stageImport(stageTableAction(emptyPending(), 'truncate'), item('i1', 3)), item('i2', 4)),
      [b.id]: stageImport(emptyPending(), item('i3', 5)),
      [c.id]: stageTableAction(emptyPending(), 'truncate'),
    },
    [a, b, c],
  );
  const all = [a.id, b.id, c.id];

  test('sums the files of each table that has one', () => {
    expect(importedCounts(bundles, { emptied: all, applied: all })).toEqual({
      [a.id]: inserted(7, true),
      [b.id]: inserted(5),
    });
  });

  test('a table that was only emptied before the import failed counts 0', () => {
    expect(importedCounts(bundles, { emptied: [a.id], applied: [] })).toEqual({ [a.id]: inserted(0, true) });
    expect(importedCounts(bundles, { emptied: [], applied: [] })).toEqual({});
  });
});
