import { describe, expect, spyOn, test } from 'bun:test';
import * as core from '@db/core';
import type { CollectionSchema, DocValue } from '@db/shared';
import { emptyPending, flattenPending } from '../pendingChanges';
import { collectionTable, fieldValue, NO_FIELDS_SEEN } from './collectionTable';
import { translatorFor } from '../../i18n';
import { setAt } from '../jsonTree/treeEdit';
import { bsonFormat } from './bsonFormat';
import { DocEditError } from './docEdit';
import { MISSING_FIELD, REMOVE_FIELD } from './documentCellCodec';
import { formatEditable } from './docTree';
import {
  deleteStaged,
  documentCopyText,
  documentValueLabel,
  replacedEditsNotice,
  shownDocument,
  shownRowDocument,
  stageDocumentCell,
  stageDocumentDeletes,
  stageDocumentReplace,
} from './documentPending';
import { documentOpsForBundle } from './documentPlan';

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

describe('deleteStaged', () => {
  test('is true for the documents staged for deletion only', () => {
    const [ada, other] = [doc(['_id', oid(1)], ['name', str('Ada')]), doc(['_id', str('k')])];
    const pending = stageDocumentDeletes(emptyPending(), rowsOf(ada));
    expect(deleteStaged(ada, pending)).toBe(true);
    expect(deleteStaged(other, pending)).toBe(false);
    expect(deleteStaged(ada, emptyPending())).toBe(false);
    expect(deleteStaged(doc(['name', str('Ada')]), pending)).toBe(false);
  });

  test('an edit staged before the deletion does not hide it', () => {
    const [row] = rowsOf(doc(['_id', oid(1)], ['name', str('Ada')]));
    const edited = stageDocumentCell(emptyPending(), row, 'name', str('Ada'), str('Grace'));
    const pending = stageDocumentDeletes(edited, [row]);
    expect(deleteStaged(shownRowDocument(row, pending), pending)).toBe(true);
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

describe('a document edited as a tree', () => {
  test('stages the changed field alone, through the text the server reads', async () => {
    const original = doc(
      ['_id', oid(1)],
      ['visits', { t: 'int64', v: '9007199254740993' }],
      ['address', doc(['city', str('Lisbon')], ['zip', str('1')])],
    );
    const tree = setAt(original, ['address', 'city'], str('Porto'));
    const text = bsonFormat.formatText(tree);
    expect(text).toContain('"visits": NumberLong("9007199254740993")');
    // A copy, as the server's answer is: nothing may depend on the tree's identity.
    const parse = spyOn(core, 'documentValueParse').mockResolvedValue(structuredClone(tree));
    try {
      const next = stageDocumentReplace(emptyPending(), original, await bsonFormat.parseText(text));
      expect(parse).toHaveBeenCalledWith(text);
      expect(next.updates.map((u) => [u.columnName, u.oldValue, u.newValue])).toEqual([
        ['address', doc(['city', str('Lisbon')], ['zip', str('1')]), doc(['city', str('Porto')], ['zip', str('1')])],
      ]);
    } finally {
      parse.mockRestore();
    }
  });
});

describe('stageDocumentReplace before values', () => {
  test('a parent field with staged child edits records the loaded value as its before', () => {
    const original = doc(['_id', oid(1)], ['address', doc(['city', str('Lisbon')])], ['tags', doc(['a', int('1')])]);
    const [row] = collectionTable(collection, NO_FIELDS_SEEN, [original], null, new Set(['address', 'tags'])).rows;
    let pending = stageDocumentCell(emptyPending(), row, 'address.city', str('Lisbon'), str('Porto'));
    pending = stageDocumentCell(pending, row, 'tags.a', int('1'), int('2'));
    const shown = shownDocument(original, pending);
    const next = stageDocumentReplace(pending, shown, doc(['_id', oid(1)], ['address', str('moved')]));
    expect(next.updates.map((u) => [u.columnName, u.oldValue, u.newValue])).toEqual([
      ['address', doc(['city', str('Lisbon')]), str('moved')],
      ['tags', doc(['a', int('1')]), REMOVE_FIELD],
    ]);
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

describe('a parent edit after a child edit', () => {
  const original = doc(['_id', oid(1)], ['address', doc(['city', str('Lisbon')], ['zip', str('1')])]);
  const [expandedRow] = collectionTable(collection, NO_FIELDS_SEEN, [original], null, new Set(['address'])).rows;
  const [collapsedRow] = rowsOf(original);
  const written = (pending: ReturnType<typeof emptyPending>) => {
    const [bundle] = flattenPending({ 'shop.users': pending }, [], 'shop');
    const [{ op }] = documentOpsForBundle(bundle, pending.documentOriginals ?? {});
    return op.kind === 'replace' ? op.replacement : null;
  };

  test('the parent value replaces the staged child edit, which Pending Changes stops listing', () => {
    let pending = stageDocumentCell(emptyPending(), expandedRow, 'address.city', str('Lisbon'), str('Porto'));
    const parent = doc(['city', str('Lisbon')], ['zip', str('2')]);
    pending = stageDocumentCell(pending, collapsedRow, 'address', collapsedRow.address, parent);
    expect(pending.updates.map((u) => u.columnName)).toEqual(['address']);
    expect(shownDocument(original, pending)).toEqual(doc(['_id', oid(1)], ['address', parent]));
  });

  test('a child edit after that applies over the parent value, and the write matches what is shown', () => {
    let pending = stageDocumentCell(emptyPending(), expandedRow, 'address.city', str('Lisbon'), str('Porto'));
    pending = stageDocumentCell(pending, collapsedRow, 'address', collapsedRow.address, doc(['city', str('Lisbon')], ['zip', str('2')]));
    pending = stageDocumentCell(pending, expandedRow, 'address.city', str('Lisbon'), str('Faro'));
    expect(pending.updates.map((u) => [u.columnName, u.newValue])).toEqual([
      ['address', doc(['city', str('Lisbon')], ['zip', str('2')])],
      ['address.city', str('Faro')],
    ]);
    const shown = shownDocument(original, pending);
    expect(shown).toEqual(doc(['_id', oid(1)], ['address', doc(['city', str('Faro')], ['zip', str('2')])]));
    expect(written(pending)).toBe(formatEditable(shown));
  });
});

describe('a parent edit two levels down', () => {
  const geo = (lat: string, lng: string) => doc(['lat', str(lat)], ['lng', str(lng)]);
  const original = doc(['_id', oid(1)], ['address', doc(['geo', geo('1', '2')])], ['x.y', int('1')], ['x', doc(['y', int('2')])]);
  const [deepRow] = collectionTable(collection, NO_FIELDS_SEEN, [original], null, new Set(['address', 'address.geo', 'x'])).rows;
  const [midRow] = collectionTable(collection, NO_FIELDS_SEEN, [original], null, new Set(['address'])).rows;

  test('drops staged edits under the edited path, and the write matches what is shown', () => {
    let pending = stageDocumentCell(emptyPending(), deepRow, 'address.geo.lat', str('1'), str('9'));
    pending = stageDocumentCell(pending, midRow, 'address.geo', midRow['address.geo'], geo('1', '5'));
    expect(pending.updates.map((u) => u.columnName)).toEqual(['address.geo']);
    pending = stageDocumentCell(pending, deepRow, 'address.geo.lat', str('1'), str('7'));
    expect(pending.updates.map((u) => u.columnName)).toEqual(['address.geo', 'address.geo.lat']);
    const shown = shownDocument(original, pending);
    expect(fieldValue(shown, 'address.geo')).toEqual(geo('7', '5'));
    const [bundle] = flattenPending({ 'shop.users': pending }, [], 'shop');
    const [{ op }] = documentOpsForBundle(bundle, pending.documentOriginals ?? {});
    expect(op).toEqual(expect.objectContaining({ replacement: formatEditable(shown) }));
  });

  test('a literal dotted key is not under the object that shares its prefix', () => {
    let pending = stageDocumentCell(emptyPending(), deepRow, 'x.y', int('1'), int('5'));
    pending = stageDocumentCell(pending, deepRow, 'x', doc(['y', int('2')]), doc(['y', int('3')]));
    expect(pending.updates.map((u) => u.columnName)).toEqual(['x.y', 'x']);
  });

  test('an edit of a sibling or of the same column drops nothing', () => {
    let pending = stageDocumentCell(emptyPending(), deepRow, 'address.geo.lat', str('1'), str('9'));
    pending = stageDocumentCell(pending, deepRow, 'address.geo.lng', str('2'), str('8'));
    pending = stageDocumentCell(pending, deepRow, 'address.geo.lat', str('1'), str('6'));
    expect(pending.updates.map((u) => u.columnName)).toEqual(['address.geo.lat', 'address.geo.lng']);
  });
});

describe('replacedEditsNotice', () => {
  const original = doc(['_id', oid(1)], ['address', doc(['city', str('Lisbon')], ['zip', str('1')])], ['name', str('Ada')]);
  const [expandedRow] = collectionTable(collection, NO_FIELDS_SEEN, [original], null, new Set(['address'])).rows;
  const [row] = rowsOf(original);

  test('names how many staged edits a parent edit replaced', () => {
    let before = stageDocumentCell(emptyPending(), expandedRow, 'address.city', str('Lisbon'), str('Porto'));
    before = stageDocumentCell(before, expandedRow, 'address.zip', str('1'), str('2'));
    before = stageDocumentCell(before, row, 'name', str('Ada'), str('Grace'));
    const after = stageDocumentCell(before, row, 'address', row.address, str('moved'));
    expect(replacedEditsNotice(before, after, 'address')).toBe('Replaced 2 staged edits inside address');
    const one = stageDocumentCell(emptyPending(), expandedRow, 'address.city', str('Lisbon'), str('Porto'));
    expect(replacedEditsNotice(one, stageDocumentCell(one, row, 'address', row.address, str('moved')), 'address')).toBe(
      'Replaced 1 staged edit inside address',
    );
  });

  test('is null when nothing staged was replaced', () => {
    const before = stageDocumentCell(emptyPending(), row, 'name', str('Ada'), str('Grace'));
    expect(replacedEditsNotice(before, stageDocumentCell(before, row, 'name', str('Grace'), str('Lin')), 'name')).toBeNull();
    expect(replacedEditsNotice(before, stageDocumentCell(before, row, 'address', row.address, str('x')), 'address')).toBeNull();
  });
});

describe('shownRowDocument', () => {
  test('a row clones with its staged edits applied, as Copy Document copies it', () => {
    const original = doc(['_id', oid(1)], ['name', str('Ada')], ['age', int('36')]);
    const [row] = rowsOf(original);
    const pending = stageDocumentCell(emptyPending(), row, 'name', str('Ada'), str('Grace'));
    expect(shownRowDocument(row, pending)).toEqual(doc(['_id', oid(1)], ['name', str('Grace')], ['age', int('36')]));
    expect(shownRowDocument(row, emptyPending())).toEqual(original);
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

describe('document edit messages localized', () => {
  const pt = translatorFor('pt-BR').t;
  const es = translatorFor('es').t;

  test('a refused replace reads in the reader locale', () => {
    const attempt = (edited: DocValue) => {
      try {
        stageDocumentReplace(emptyPending(), doc(['_id', oid(1)], ['name', str('Ada')]), edited);
      } catch (error) {
        return error as DocEditError;
      }
    };
    expect(attempt(doc(['_id', oid(2)]))?.text(es)).toBe('El _id no se puede cambiar. Inserta una copia y elimina el original.');
    expect(attempt({ t: 'array', items: [] })?.text(pt)).toBe(
      'Um documento deve ser um objeto, como { name: "Ada" }.',
    );
    expect(attempt(doc(['_id', oid(1)], ['a.b', int('1')]))?.text(es)).toContain('a.b: un nombre de campo nuevo con punto');
  });

  test('labels for staged cells', () => {
    expect(documentValueLabel(MISSING_FIELD, pt)).toBe('(sem campo)');
    expect(documentValueLabel(REMOVE_FIELD, es)).toBe('(campo quitado)');
    expect(documentValueLabel(doc(['a', int('1')], ['b', int('2')]), pt)).toBe('{ 2 campos }');
    expect(documentValueLabel(str('Ada'), pt)).toBe('"Ada"');
  });

  test('the replaced-edits notice pluralizes per locale', () => {
    const original = doc(['_id', oid(1)], ['address', doc(['city', str('Lisbon')], ['zip', str('1')])]);
    const [expandedRow] = collectionTable(collection, NO_FIELDS_SEEN, [original], null, new Set(['address'])).rows;
    const [row] = rowsOf(original);
    const before = stageDocumentCell(emptyPending(), expandedRow, 'address.city', str('Lisbon'), str('Porto'));
    const after = stageDocumentCell(before, row, 'address', row.address, str('moved'));
    expect(replacedEditsNotice(before, after, 'address', pt)).toBe('Substituída 1 edição preparada dentro de address');
    expect(replacedEditsNotice(before, after, 'address', es)).toBe('Se reemplazó 1 edición preparada dentro de address');
  });
});
