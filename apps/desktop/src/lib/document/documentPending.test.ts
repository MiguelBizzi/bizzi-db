import { describe, expect, test } from 'bun:test';
import type { CollectionSchema, DocValue } from '@db/shared';
import { emptyPending } from '../pendingChanges';
import { collectionTable, NO_FIELDS_SEEN } from './collectionTable';
import { DocEditError } from './docEdit';
import { MISSING_FIELD, REMOVE_FIELD } from './documentCellCodec';
import { formatEditable } from './docTree';
import { documentCopyText, documentValueLabel, stageDocumentCell, stageDocumentDeletes, stageDocumentReplace } from './documentPending';

const collection: CollectionSchema = {
  id: 'shop.users',
  database: 'shop',
  name: 'users',
  kind: 'collection',
  capped: false,
  indexes: [],
};

const oid = (n: number): DocValue => ({ t: 'objectId', v: String(n).padStart(24, '0') });
const doc = (...entries: [string, DocValue][]): DocValue => ({ t: 'object', entries });
const str = (v: string): DocValue => ({ t: 'string', v });
const int = (v: string): DocValue => ({ t: 'int32', v });

const rowsOf = (...docs: DocValue[]) => collectionTable(collection, NO_FIELDS_SEEN, docs, null).rows;

describe('stageDocumentCell', () => {
  test('keys the change by _id text', () => {
    const [row] = rowsOf(doc(['_id', oid(1)], ['name', str('Ada')]));
    const next = stageDocumentCell(emptyPending(), row, 'name', str('Ada'), str('Grace'));
    const key = formatEditable(oid(1));
    expect(next.updates).toEqual([
      { rowId: key, primaryKeyValue: key, columnName: 'name', oldValue: str('Ada'), newValue: str('Grace') },
    ]);
  });

  test('snapshot taken on first edit only', () => {
    const original = doc(['_id', oid(1)], ['name', str('Ada')], ['age', int('36')]);
    const [row] = rowsOf(original);
    const first = stageDocumentCell(emptyPending(), row, 'name', str('Ada'), str('Grace'));
    const second = stageDocumentCell(first, { ...row, name: str('Grace') }, 'age', int('36'), int('40'));
    expect(second.documentOriginals).toEqual({ [formatEditable(oid(1))]: original });
    expect(second.updates.map((u) => u.columnName)).toEqual(['name', 'age']);
  });

  test('a second edit of the same cell replaces its new value', () => {
    const [row] = rowsOf(doc(['_id', oid(1)], ['name', str('Ada')]));
    const first = stageDocumentCell(emptyPending(), row, 'name', str('Ada'), str('Grace'));
    const second = stageDocumentCell(first, row, 'name', str('Grace'), str('Lin'));
    expect(second.updates).toHaveLength(1);
    expect(second.updates[0].oldValue).toEqual(str('Ada'));
    expect(second.updates[0].newValue).toEqual(str('Lin'));
  });

  test('snapshot survives reload', () => {
    const original = doc(['_id', oid(1)], ['name', str('Ada')]);
    const staged = stageDocumentCell(emptyPending(), rowsOf(original)[0], 'name', str('Ada'), str('Grace'));
    const [reloaded] = rowsOf(doc(['_id', oid(1)], ['name', str('Changed elsewhere')], ['extra', int('1')]));
    const next = stageDocumentCell(staged, reloaded, 'extra', int('1'), int('2'));
    expect(next.documentOriginals?.[formatEditable(oid(1))]).toEqual(original);
  });

  test('odd keys survive in the snapshot, in document order', () => {
    const original = doc(['_id', oid(1)], ['b', str('x')], ['10', int('1')], ['2', int('2')], ['a.b', str('y')], ['', str('z')]);
    const [row] = rowsOf(original);
    const next = stageDocumentCell(emptyPending(), row, 'b', str('x'), str('w'));
    expect(next.documentOriginals?.[formatEditable(oid(1))]).toEqual(original);
  });
});

describe('stageDocumentDeletes', () => {
  test('one delete per row, keyed by _id text, without duplicates', () => {
    const rows = rowsOf(doc(['_id', oid(1)], ['name', str('Ada')]), doc(['_id', str('k')]));
    const once = stageDocumentDeletes(emptyPending(), rows);
    const twice = stageDocumentDeletes(once, rows.slice(0, 1));
    expect(twice.deletes.map((d) => d.primaryKeyValue)).toEqual([formatEditable(oid(1)), '"k"']);
    expect(twice.deletes[0].rowData).toEqual({ _id: oid(1), name: str('Ada') });
  });
});

describe('stageDocumentReplace', () => {
  const original = doc(['_id', oid(1)], ['name', str('Ada')], ['age', int('36')], ['city', str('Lisbon')]);

  test('replace diff from Edit Document', () => {
    const edited = doc(['_id', oid(1)], ['name', str('Grace')], ['age', int('36')], ['tags', { t: 'array', items: [] }]);
    const next = stageDocumentReplace(emptyPending(), original, edited);
    expect(next.updates.map((u) => [u.columnName, u.oldValue, u.newValue])).toEqual([
      ['name', str('Ada'), str('Grace')],
      ['tags', MISSING_FIELD, { t: 'array', items: [] }],
      ['city', str('Lisbon'), REMOVE_FIELD],
    ]);
    expect(next.documentOriginals?.[formatEditable(oid(1))]).toEqual(original);
  });

  test('a new field name with a dot is refused, since staging would read it as a path', () => {
    const edited = doc(['_id', oid(1)], ['name', str('Ada')], ['age', int('36')], ['city', str('Lisbon')], ['a.b', int('1')]);
    expect(() => stageDocumentReplace(emptyPending(), original, edited)).toThrow(DocEditError);
    const literal = doc(['_id', oid(1)], ['a.b', int('1')]);
    expect(stageDocumentReplace(emptyPending(), literal, doc(['_id', oid(1)], ['a.b', int('2')])).updates).toHaveLength(1);
  });

  test('a text without _id keeps the original one', () => {
    const next = stageDocumentReplace(emptyPending(), original, doc(['name', str('Ada')], ['age', int('36')], ['city', str('Lisbon')]));
    expect(next.updates).toEqual([]);
  });

  test('changing _id is refused with the server message', () => {
    expect(() => stageDocumentReplace(emptyPending(), original, doc(['_id', oid(2)]))).toThrow(
      '_id cannot be changed. Insert a copy and delete the original instead.',
    );
  });

  test('a value that is not a document is refused', () => {
    expect(() => stageDocumentReplace(emptyPending(), original, { t: 'array', items: [] })).toThrow();
  });

  test('keeps the first snapshot and the first old value', () => {
    const [row] = rowsOf(original);
    const staged = stageDocumentCell(emptyPending(), row, 'name', str('Ada'), str('Grace'));
    const shown = doc(['_id', oid(1)], ['name', str('Grace')], ['age', int('36')], ['city', str('Lisbon')]);
    const next = stageDocumentReplace(staged, shown, doc(['_id', oid(1)], ['name', str('Lin')], ['age', int('36')], ['city', str('Lisbon')]));
    expect(next.updates).toEqual([
      expect.objectContaining({ columnName: 'name', oldValue: str('Ada'), newValue: str('Lin') }),
    ]);
    expect(next.documentOriginals?.[formatEditable(oid(1))]).toEqual(original);
  });
});

describe('documentValueLabel', () => {
  test('reads BSON values, the grid sentinels and the raw Set as values', () => {
    expect(documentValueLabel(str('Ada'))).toBe('"Ada"');
    expect(documentValueLabel({ t: 'int64', v: '7' })).toBe('7');
    expect(documentValueLabel(oid(1))).toBe("ObjectId('000000000000000000000001')");
    expect(documentValueLabel(MISSING_FIELD)).toBe('(no field)');
    expect(documentValueLabel(REMOVE_FIELD)).toBe('(field removed)');
    expect(documentValueLabel(null)).toBe('null');
  });
});

describe('expanded fields', () => {
  const expandedRows = (...docs: DocValue[]) =>
    collectionTable(collection, NO_FIELDS_SEEN, docs, null, new Set(['address'])).rows;
  const key = formatEditable(oid(1));

  test('a child edit into a field that is not an object is refused when staged', () => {
    const [, row] = expandedRows(
      doc(['_id', oid(2)], ['address', doc(['city', str('Lisbon')])]),
      doc(['_id', oid(1)], ['address', str('somewhere')]),
    );
    expect(() => stageDocumentCell(emptyPending(), row, 'address.city', MISSING_FIELD, str('Porto'))).toThrow(DocEditError);
  });

  test('a child edit keeps the whole document as the snapshot', () => {
    const original = doc(['_id', oid(1)], ['address', doc(['city', str('Lisbon')])]);
    const [row] = expandedRows(original);
    const next = stageDocumentCell(emptyPending(), row, 'address.city', str('Lisbon'), str('Porto'));
    expect(next.documentOriginals).toEqual({ [key]: original });
    expect(next.updates.map((u) => u.columnName)).toEqual(['address.city']);
  });

  test('Edit Document replacing the parent drops staged edits inside it, which the editor already showed', () => {
    const original = doc(['_id', oid(1)], ['address', doc(['city', str('Lisbon')])], ['a.b', int('1')], ['a', doc()]);
    const [row] = expandedRows(original);
    let pending = stageDocumentCell(emptyPending(), row, 'address.city', str('Lisbon'), str('Porto'));
    pending = stageDocumentCell(pending, row, 'a.b', int('1'), int('2'));
    const shown = doc(['_id', oid(1)], ['address', doc(['city', str('Porto')])], ['a.b', int('2')], ['a', doc()]);
    const edited = doc(['_id', oid(1)], ['address', str('moved')], ['a.b', int('2')], ['a', doc(['z', int('1')])]);
    const next = stageDocumentReplace(pending, shown, edited);
    // The literal "a.b" key is not inside the object a, so its edit stays.
    expect(next.updates.map((u) => [u.columnName, u.newValue])).toEqual([
      ['a.b', int('2')],
      ['address', str('moved')],
      ['a', doc(['z', int('1')])],
    ]);
  });
});

describe('documentCopyText', () => {
  const original = doc(['_id', oid(1)], ['name', str('Ada')], ['n', { t: 'int64', v: '5' }]);

  test('copies the stored document in shell notation when nothing is staged', () => {
    expect(documentCopyText(original, emptyPending())).toBe(
      '{\n  "_id": ObjectId("000000000000000000000001"),\n  "name": "Ada",\n  "n": NumberLong("5")\n}',
    );
  });

  test('copies what the row shows: staged cell edits applied over the snapshot', () => {
    const [row] = rowsOf(original);
    const pending = stageDocumentCell(emptyPending(), row, 'name', str('Ada'), str('Grace'));
    expect(documentCopyText(original, pending)).toContain('"name": "Grace"');
  });
});
