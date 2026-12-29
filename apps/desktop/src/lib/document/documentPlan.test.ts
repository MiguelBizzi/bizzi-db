import { describe, expect, test } from 'bun:test';
import type { DocValue, Namespace, PendingImport, PendingModifications } from '@db/shared';
import { emptyPending, flattenPending, stageTableAction, type PendingChangeRef, type TablePendingBundle } from '../pendingChanges';
import { MISSING_FIELD, REMOVE_FIELD } from './documentCellCodec';
import { DocEditError } from './docEdit';
import { formatEditable } from './docTree';
import { translatorFor } from '../../i18n';
import { stageImport } from '../pendingImport';
import {
  applyCells,
  documentChangePreview,
  documentOpPreview,
  documentOpsForBundle,
  documentScriptPreview,
  DOCUMENTS_PER_OP,
  remainingAfterApply,
  sameRef,
} from './documentPlan';

const oid = (n: number): DocValue => ({ t: 'objectId', v: String(n).padStart(24, '0') });
const doc = (...entries: [string, DocValue][]): DocValue => ({ t: 'object', entries });
const str = (v: string): DocValue => ({ t: 'string', v });
const int = (v: string): DocValue => ({ t: 'int32', v });
const ns: Namespace = { database: 'shop', collection: 'users' };

const idText = formatEditable(oid(1));

function update(columnName: string, oldValue: unknown, newValue: unknown, rowId = idText) {
  return { rowId, primaryKeyValue: rowId, columnName, oldValue, newValue };
}

function bundleOf(pending: PendingModifications): TablePendingBundle {
  return flattenPending({ 'shop.users': pending }, [], 'shop')[0];
}

describe('applyCells', () => {
  test('added field appended, removed field dropped, order kept', () => {
    const original = doc(['_id', oid(1)], ['a', int('1')], ['b', int('2')], ['c', int('3')]);
    const next = applyCells(original, [
      update('c', int('3'), int('30')),
      update('z', MISSING_FIELD, str('new')),
      update('a', int('1'), REMOVE_FIELD),
    ]);
    expect(next).toEqual(doc(['_id', oid(1)], ['b', int('2')], ['c', int('30')], ['z', str('new')]));
  });

  test('the raw Set as values become BSON null and an empty string', () => {
    const original = doc(['_id', oid(1)], ['a', int('1')], ['b', str('x')]);
    expect(applyCells(original, [update('a', int('1'), null), update('b', str('x'), '')])).toEqual(
      doc(['_id', oid(1)], ['a', { t: 'null' }], ['b', str('')]),
    );
  });
});

describe('applyCells on an expanded field', () => {
  const address = (...entries: [string, DocValue][]) => ['address', doc(...entries)] as [string, DocValue];

  test('writes into the nested object and keeps sibling order', () => {
    const original = doc(['_id', oid(1)], address(['street', str('Main')], ['city', str('Lisbon')], ['zip', int('1')]), ['age', int('3')]);
    expect(applyCells(original, [update('address.city', str('Lisbon'), str('Porto'))])).toEqual(
      doc(['_id', oid(1)], address(['street', str('Main')], ['city', str('Porto')], ['zip', int('1')]), ['age', int('3')]),
    );
  });

  test('a new child is appended to the object', () => {
    const original = doc(['_id', oid(1)], address(['city', str('Lisbon')]));
    expect(applyCells(original, [update('address.zip', MISSING_FIELD, int('9'))])).toEqual(
      doc(['_id', oid(1)], address(['city', str('Lisbon')], ['zip', int('9')])),
    );
  });

  test('creates the object when the document has no such field', () => {
    const original = doc(['_id', oid(1)], ['name', str('Ada')]);
    expect(applyCells(original, [update('address.geo.lat', MISSING_FIELD, int('1'))])).toEqual(
      doc(['_id', oid(1)], ['name', str('Ada')], address(['geo', doc(['lat', int('1')])])),
    );
  });

  test('refuses to write into a field that is not an object', () => {
    const original = doc(['_id', oid(1)], ['address', str('somewhere')]);
    expect(() => applyCells(original, [update('address.city', MISSING_FIELD, str('Porto'))])).toThrow(DocEditError);
    const nulled = doc(['_id', oid(1)], ['address', { t: 'null' }]);
    expect(() => applyCells(nulled, [update('address.city', MISSING_FIELD, str('Porto'))])).toThrow(DocEditError);
  });

  test('removing a child removes only that key', () => {
    const original = doc(['_id', oid(1)], address(['street', str('Main')], ['city', str('Lisbon')]), ['age', int('3')]);
    expect(applyCells(original, [update('address.city', str('Lisbon'), REMOVE_FIELD)])).toEqual(
      doc(['_id', oid(1)], address(['street', str('Main')]), ['age', int('3')]),
    );
    expect(applyCells(original, [update('address.street', str('Main'), MISSING_FIELD)])).toEqual(
      doc(['_id', oid(1)], address(['city', str('Lisbon')]), ['age', int('3')]),
    );
  });

  test('removing a child of a missing or non-object field changes nothing', () => {
    const original = doc(['_id', oid(1)], ['address', str('somewhere')]);
    expect(applyCells(original, [update('address.city', MISSING_FIELD, REMOVE_FIELD)])).toEqual(original);
    expect(applyCells(original, [update('other.city', MISSING_FIELD, REMOVE_FIELD)])).toEqual(original);
  });

  test('odd keys: a literal top-level "a.b" is written as before and the object a is untouched', () => {
    const original = doc(['_id', oid(1)], ['t', int('1')], ['a.b', int('3')], ['a', doc(['b', int('7')])], ['', int('4')]);
    expect(applyCells(original, [update('a.b', int('3'), int('33'))])).toEqual(
      doc(['_id', oid(1)], ['t', int('1')], ['a.b', int('33')], ['a', doc(['b', int('7')])], ['', int('4')]),
    );
    expect(applyCells(original, [update('a.c', MISSING_FIELD, int('5'))])).toEqual(
      doc(['_id', oid(1)], ['t', int('1')], ['a.b', int('3')], ['a', doc(['b', int('7')], ['c', int('5')])], ['', int('4')]),
    );
  });
});

describe('documentOpsForBundle', () => {
  test('a staged child edit replaces the document with only that value changed', () => {
    const original = doc(
      ['_id', oid(1)],
      ['address', doc(['street', str('Main')], ['city', str('Lisbon')])],
      ['n', { t: 'int64', v: '7' }],
    );
    const pending = {
      ...emptyPending(),
      updates: [update('address.city', str('Lisbon'), str('Porto'))],
      documentOriginals: { [idText]: original },
    };
    const [{ op }] = documentOpsForBundle(bundleOf(pending), pending.documentOriginals);
    expect(op).toEqual({
      kind: 'replace',
      original: formatEditable(original),
      replacement: formatEditable(
        doc(['_id', oid(1)], ['address', doc(['street', str('Main')], ['city', str('Porto')])], ['n', { t: 'int64', v: '7' }]),
      ),
    });
  });
});

describe('documentOpsForBundle', () => {
  test('documentOpsForBundle keeps untouched field types', () => {
    const original = doc(
      ['_id', oid(1)],
      ['n', { t: 'int64', v: '9007199254740993' }],
      ['price', { t: 'decimal128', v: '0.10' }],
      ['at', { t: 'date', v: '2024-01-02T03:04:05.006Z' }],
      ['name', str('Ada')],
    );
    const pending = { ...emptyPending(), updates: [update('name', str('Ada'), str('Grace'))], documentOriginals: { [idText]: original } };
    const [{ ref, op }] = documentOpsForBundle(bundleOf(pending), pending.documentOriginals);
    expect(ref).toEqual({ kind: 'update', tableId: 'shop.users', rowId: idText });
    expect(op.kind).toBe('replace');
    if (op.kind !== 'replace') return;
    expect(op.original).toBe(formatEditable(original));
    expect(op.replacement).toContain('"n": {"$numberLong": "9007199254740993"}');
    expect(op.replacement).toContain('"price": {"$numberDecimal": "0.10"}');
    expect(op.replacement).toContain('"at": {"$date": "2024-01-02T03:04:05.006Z"}');
    expect(op.replacement).toContain('"name": "Grace"');
  });

  test('odd keys survive', () => {
    const original = doc(['_id', oid(1)], ['10', int('1')], ['2', int('2')], ['a.b', int('3')], ['', int('4')]);
    const pending = { ...emptyPending(), updates: [update('a.b', int('3'), int('33'))], documentOriginals: { [idText]: original } };
    const [{ op }] = documentOpsForBundle(bundleOf(pending), pending.documentOriginals);
    expect(op).toEqual({
      kind: 'replace',
      original: formatEditable(original),
      replacement: formatEditable(doc(['_id', oid(1)], ['10', int('1')], ['2', int('2')], ['a.b', int('33')], ['', int('4')])),
    });
  });

  test('a document staged for delete sends no replace, whose guard could refuse the delete', () => {
    const pending = {
      ...emptyPending(),
      updates: [update('name', str('Ada'), str('Grace'))],
      deletes: [{ rowId: idText, primaryKeyValue: idText, rowData: {} }],
      documentOriginals: { [idText]: doc(['_id', oid(1)], ['name', str('Ada')]) },
    };
    expect(documentOpsForBundle(bundleOf(pending), pending.documentOriginals)).toEqual([
      { ref: { kind: 'delete', tableId: 'shop.users', rowId: idText }, op: { kind: 'delete', ids: [idText] } },
    ]);
  });

  test('one delete per row, then the table action', () => {
    const pending: PendingModifications = {
      ...emptyPending(),
      deletes: [
        { rowId: idText, primaryKeyValue: idText, rowData: {} },
        { rowId: '"k"', primaryKeyValue: '"k"', rowData: {} },
      ],
    };
    expect(documentOpsForBundle(bundleOf(pending), {})).toEqual([
      { ref: { kind: 'delete', tableId: 'shop.users', rowId: idText }, op: { kind: 'delete', ids: [idText] } },
      { ref: { kind: 'delete', tableId: 'shop.users', rowId: '"k"' }, op: { kind: 'delete', ids: ['"k"'] } },
    ]);
    expect(documentOpsForBundle(bundleOf({ ...emptyPending(), tableAction: 'truncate' }), {})).toEqual([
      { ref: { kind: 'truncate', tableId: 'shop.users' }, op: { kind: 'deleteAll' } },
    ]);
    expect(documentOpsForBundle(bundleOf({ ...emptyPending(), tableAction: 'drop' }), {})).toEqual([
      { ref: { kind: 'drop', tableId: 'shop.users' }, op: { kind: 'drop' } },
    ]);
  });
});

describe('documentOpPreview', () => {
  test('preview text per op', () => {
    const original = doc(['_id', oid(1)], ['name', str('Ada')]);
    const replacement = doc(['_id', oid(1)], ['name', str('Grace')]);
    expect(
      documentOpPreview(ns, { kind: 'replace', original: formatEditable(original), replacement: formatEditable(replacement) }),
    ).toBe(`db.users.replaceOne({ _id: {"$oid": "000000000000000000000001"} }, ${formatEditable(replacement)})`);
    expect(documentOpPreview(ns, { kind: 'delete', ids: [idText] })).toBe(
      'db.users.deleteOne({ _id: {"$oid": "000000000000000000000001"} })',
    );
    expect(documentOpPreview(ns, { kind: 'deleteAll' })).toBe('db.users.deleteMany({})');
    expect(documentOpPreview(ns, { kind: 'drop' })).toBe('db.users.drop()');
  });

  test('collection names that are not identifiers use getCollection', () => {
    expect(documentOpPreview({ database: 'shop', collection: 'order-items' }, { kind: 'drop' })).toBe(
      'db.getCollection("order-items").drop()',
    );
    expect(documentOpPreview({ database: 'shop', collection: 'a.b' }, { kind: 'deleteAll' })).toBe(
      'db.getCollection("a.b").deleteMany({})',
    );
  });

  test('an _id that is a document is found among nested fields', () => {
    const original = doc(['_id', doc(['k', int('1')], ['v', str('x')])], ['nested', doc(['_id', int('9')])]);
    expect(documentOpPreview(ns, { kind: 'replace', original: formatEditable(original), replacement: '{}' })).toBe(
      `db.users.replaceOne({ _id: ${formatEditable(doc(['k', int('1')], ['v', str('x')])).replaceAll('\n', '\n  ')} }, {})`,
    );
  });

  test('the script lists every op of every bundle in order', () => {
    const pending = { ...emptyPending(), deletes: [{ rowId: idText, primaryKeyValue: idText, rowData: {} }], tableAction: null };
    const other: PendingModifications = { ...emptyPending(), tableAction: 'drop' };
    const bundles = flattenPending({ 'shop.users': pending, 'shop.logs': other }, [], 'shop').map((bundle) => ({
      ...bundle,
      tableName: bundle.tableId.split('.')[1],
    }));
    expect(documentScriptPreview(bundles, { 'shop.users': pending, 'shop.logs': other })).toBe(
      'db.users.deleteOne({ _id: {"$oid": "000000000000000000000001"} })\ndb.logs.drop()',
    );
  });

  test('staged collection changes follow the row changes, as they apply', () => {
    const pending = { ...emptyPending(), tableAction: 'truncate' as const };
    const bundles = flattenPending({ 'shop.users': pending }, [], 'shop').map((bundle) => ({ ...bundle, tableName: 'users' }));
    const dropIndex = {
      key: 'index:shop.users.a_1',
      objectKind: 'index' as const,
      action: 'drop' as const,
      schema: 'shop',
      name: 'a_1',
      title: 'Delete index a_1',
      sql: 'db.users.dropIndex("a_1")',
      transactional: false,
      warnings: [],
      document: { kind: 'dropIndex' as const, ns, name: 'a_1' },
    };
    expect(documentScriptPreview(bundles, { 'shop.users': pending }, [dropIndex])).toBe(
      'db.users.deleteMany({})\ndb.users.dropIndex("a_1")',
    );
    expect(documentScriptPreview([], {}, [dropIndex, { ...dropIndex, key: 'sql', document: undefined, sql: 'DROP INDEX x;' }])).toBe(
      'db.users.dropIndex("a_1")',
    );
  });
});

describe('remainingAfterApply', () => {
  const original = doc(['_id', oid(1)], ['name', str('Ada')]);
  const pending: PendingModifications = {
    ...emptyPending(),
    updates: [update('name', str('Ada'), str('Grace'))],
    deletes: [{ rowId: '"k"', primaryKeyValue: '"k"', rowData: {} }],
    documentOriginals: { [idText]: original },
  };
  const refs: PendingChangeRef[] = [
    { kind: 'update', tableId: 'shop.users', rowId: idText },
    { kind: 'delete', tableId: 'shop.users', rowId: '"k"' },
  ];

  test('partial apply keeps the rest staged', () => {
    const { pending: next, failure } = remainingAfterApply(pending, refs, [{ ok: true }]);
    expect(failure).toBeNull();
    expect(next.updates).toEqual([]);
    expect(next.documentOriginals).toEqual({});
    expect(next.deletes).toHaveLength(1);
  });

  test('conflict keeps change staged and says how to recover from a staged edit', () => {
    const conflict = 'The document changed on the server after it was loaded. Reload it and apply your edit again.';
    const { pending: next, failure } = remainingAfterApply(pending, refs, [{ ok: false, error: conflict }]);
    expect(failure).toBe(
      'The document changed on the server after you edited it. Discard this change, then edit the reloaded document.',
    );
    expect(next).toEqual(pending);
  });

  test('other errors pass through unchanged', () => {
    const { failure } = remainingAfterApply(pending, refs, [{ ok: false, error: 'E11000 duplicate key' }]);
    expect(failure).toBe('E11000 duplicate key');
  });

  test('a delete that succeeds also unstages the edit of the same document', () => {
    const both: PendingModifications = {
      ...emptyPending(),
      updates: [update('name', str('Ada'), str('Grace'))],
      deletes: [{ rowId: idText, primaryKeyValue: idText, rowData: {} }],
      documentOriginals: { [idText]: original },
    };
    const deleteRef: PendingChangeRef = { kind: 'delete', tableId: 'shop.users', rowId: idText };
    const { pending: next, failure } = remainingAfterApply(both, [deleteRef], [{ ok: true }]);
    expect(failure).toBeNull();
    expect(next.deletes).toEqual([]);
    expect(next.updates).toEqual([]);
    expect(next.documentOriginals).toEqual({});
  });

  test('a failure later in the list removes the ops before it', () => {
    const { pending: next, failure } = remainingAfterApply(pending, refs, [{ ok: true }, { ok: false, error: null }]);
    expect(failure).toBe('Operation failed');
    expect(next.updates).toEqual([]);
    expect(next.deletes).toHaveLength(1);
  });
});

describe('documents edited while their apply is running', () => {
  const original = doc(['_id', oid(1)], ['name', str('Ada')], ['age', int('1')]);
  const sent: PendingModifications = {
    ...emptyPending(),
    updates: [update('name', str('Ada'), str('Grace'))],
    documentOriginals: { [idText]: original },
  };
  const ref: PendingChangeRef = { kind: 'update', tableId: 'shop.users', rowId: idText };

  test('the later edit stays, guarded by the document as the apply left it', () => {
    const late = update('age', int('1'), int('2'));
    const current = { ...sent, updates: [...sent.updates, late] };
    const { pending: next } = remainingAfterApply(current, [ref], [{ ok: true }], undefined, sent);
    expect(next.updates).toEqual([late]);
    expect(next.documentOriginals).toEqual({
      [idText]: doc(['_id', oid(1)], ['name', str('Grace')], ['age', int('1')]),
    });
  });

  test('a failed op keeps the original guard', () => {
    const current = { ...sent, updates: [...sent.updates, update('age', int('1'), int('2'))] };
    expect(remainingAfterApply(current, [ref], [{ ok: false, error: 'x' }], undefined, sent).pending).toEqual(current);
  });
});

describe('remainingAfterApply localized', () => {
  test('failures read in the reader locale', () => {
    const refs = [{ kind: 'update' as const, tableId: 'shop.users', rowId: '1' }];
    const pending = emptyPending();
    const pt = translatorFor('pt-BR').t;
    expect(remainingAfterApply(pending, refs, [{ ok: false, error: null }], pt).failure).toBe('A operação falhou');
    const conflict = 'The document changed on the server after it was loaded. Reload it and apply your edit again.';
    expect(remainingAfterApply(pending, refs, [{ ok: false, error: conflict }], translatorFor('es').t).failure).toBe(
      'El documento cambió en el servidor después de que lo editaste. Descarta este cambio y edita el documento recargado.',
    );
    expect(remainingAfterApply(pending, refs, [{ ok: false, error: 'Host is required' }], pt).failure).toBe('Informe o host');
  });
});

test('sameRef tells two imports into one collection apart', () => {
  const ref: PendingChangeRef = { kind: 'import', tableId: 'shop.users', importId: 'a' };
  expect(sameRef(ref, { ...ref })).toBe(true);
  expect(sameRef(ref, { ...ref, importId: 'b' })).toBe(false);
});

const documentImport = (count: number, id = 'i1'): PendingImport => ({
  id,
  fileName: 'users.json',
  rowCount: count,
  columns: ['n'],
  sample: Array.from({ length: Math.min(count, 20) }, (_, n) => ({ n: String(n) })),
  payload: { kind: 'documents', documents: Array.from({ length: count }, (_, n) => `{"n": ${n}}`) },
});

const importRef: PendingChangeRef = { kind: 'import', tableId: 'shop.users', importId: 'i1' };
const documentsOf = (pending: PendingModifications, at = 0) => {
  const payload = pending.imports?.[at]?.payload;
  return payload?.kind === 'documents' ? payload.documents : [];
};

describe('planning an import', () => {
  test('2,500 documents plan 3 insertMany ops with the same ref', () => {
    const planned = documentOpsForBundle(bundleOf(stageImport(emptyPending(), documentImport(2500))), {});
    expect(DOCUMENTS_PER_OP).toBe(1000);
    expect(planned.map((item) => item.ref)).toEqual([importRef, importRef, importRef]);
    const ops = planned.map((item) => item.op);
    expect(ops.map((op) => op.kind === 'insertMany' && op.documents.length)).toEqual([1000, 1000, 500]);
    expect(ops.flatMap((op) => (op.kind === 'insertMany' ? op.documents : []))).toEqual(
      Array.from({ length: 2500 }, (_, n) => `{"n": ${n}}`),
    );
  });

  test('deleteAll comes before insertMany', () => {
    const pending = stageImport(stageTableAction(emptyPending(), 'truncate'), documentImport(1));
    expect(documentOpsForBundle(bundleOf(pending), {}).map(({ op }) => op.kind)).toEqual(['deleteAll', 'insertMany']);
  });

  test('a retry gives every document the id it had the first time', () => {
    const pending = stageImport(emptyPending(), documentImport(2500));
    const ids = (staged: PendingModifications) =>
      documentOpsForBundle(bundleOf(staged), {}).flatMap(({ op }) =>
        op.kind === 'insertMany' && op.firstId
          ? op.documents.map((text, i) => [text, (BigInt(`0x${op.firstId}`) + BigInt(i)).toString(16)])
          : [],
      );
    const first = ids(pending);
    expect(first).toHaveLength(2500);
    expect(new Set(first.map(([, id]) => id)).size).toBe(2500);
    const { pending: left } = remainingAfterApply(
      pending,
      [importRef, importRef, importRef],
      [{ ok: true, affected: 1000 }, { ok: false, affected: 499, error: 'x' }],
    );
    expect(ids(left)).toEqual(first.slice(1499));
  });
});

describe('staging after an import ran', () => {
  const refs = [importRef, importRef, importRef];
  const staged = stageImport(emptyPending(), documentImport(2500));

  test('a failed op keeps only what was not inserted', () => {
    const { pending: next, failure } = remainingAfterApply(staged, refs, [
      { ok: true, affected: 1000 },
      { ok: false, affected: 499, error: 'E11000 duplicate key' },
    ]);
    expect(failure).toBe('1,499 documents were saved. The rest are still in Pending Changes. E11000 duplicate key');
    expect(next.imports?.[0].rowCount).toBe(1001);
    expect(documentsOf(next)).toHaveLength(1001);
    expect(documentsOf(next)[0]).toBe('{"n": 1499}');
    expect(next.imports?.[0].sample).toEqual([]);
  });

  test('says how many documents a stopped import saved, and nothing when it saved none', () => {
    const failing = (affected: number) =>
      remainingAfterApply(staged, refs, [{ ok: false, affected, error: 'boom' }]).failure;
    expect(failing(1)).toBe('1 document was saved. The rest are still in Pending Changes. boom');
    expect(failing(0)).toBe('boom');
  });

  test('a duplicate on an id the import made says to check the collection', () => {
    const withPrefix = stageImport(emptyPending(), documentImport(3));
    const { payload } = withPrefix.imports![0];
    const prefix = payload.kind === 'documents' ? payload.idPrefix! : '';
    const duplicate = (id: string) =>
      `E11000 duplicate key error collection: shop.users index: _id_ dup key: { _id: ObjectId('${id}') }`;
    const failing = (error: string) =>
      remainingAfterApply(withPrefix, [importRef], [{ ok: false, affected: 0, error }]).failure;
    const own = duplicate(`${prefix}${'0'.repeat(24 - prefix.length)}`);
    expect(failing(own)).toBe(
      `An earlier attempt already saved some of these documents. Check the collection before approving again. ${own}`,
    );
    const other = duplicate('65a000000000000000000001');
    expect(failing(other)).toBe(other);
  });

  test('the sample starts at the first document that is left', () => {
    const { pending: next } = remainingAfterApply(staged, refs, [{ ok: false, affected: 3, error: 'x' }]);
    expect(next.imports?.[0].sample[0]).toEqual({ n: '3' });
    expect(documentsOf(next)[0]).toBe('{"n": 3}');
  });

  test('a finished import leaves staging', () => {
    const both = stageImport(staged, documentImport(2, 'i2'));
    const { pending: next, failure } = remainingAfterApply(both, refs, [
      { ok: true, affected: 1000 },
      { ok: true, affected: 1000 },
      { ok: true, affected: 500 },
    ]);
    expect(failure).toBeNull();
    expect(next.imports?.map((item) => item.id)).toEqual(['i2']);
  });

  test('without a count the op stays whole and the error says to check first', () => {
    const { pending: next, failure } = remainingAfterApply(staged, refs, [
      { ok: true, affected: 1000 },
      { ok: false, affected: null, error: 'connection reset' },
    ]);
    expect(next.imports?.[0].rowCount).toBe(1500);
    expect(failure).toBe(
      'The insert stopped without saying how many documents were saved, so some may already be stored. Check the collection before retrying. connection reset',
    );
  });

  test('a failure before the import leaves it alone', () => {
    const emptied = stageImport(stageTableAction(emptyPending(), 'truncate'), documentImport(2));
    const { pending: next, failure } = remainingAfterApply(
      emptied,
      [{ kind: 'truncate', tableId: 'shop.users' }, importRef],
      [{ ok: false, error: 'not allowed' }],
    );
    expect(failure).toBe('not allowed');
    expect(next).toEqual(emptied);
  });
});

describe('previewing an import', () => {
  const usersBundle = (pending: PendingModifications) => ({ ...bundleOf(pending), tableName: 'users' });
  const previewOf = (item: PendingImport) => {
    const pending = stageImport(emptyPending(), item);
    return documentChangePreview(usersBundle(pending), importRef, { 'shop.users': pending });
  };

  test('preview shows insertMany with the first 20 documents', () => {
    const preview = previewOf(documentImport(2500)) ?? '';
    expect(preview.startsWith('db.users.insertMany([\n{"n": 0},\n{"n": 1},\n')).toBe(true);
    expect(preview.endsWith('{"n": 19}\n])\n// 2,480 more documents from users.json')).toBe(true);
  });

  test('a short import is shown whole', () => {
    expect(previewOf(documentImport(1))).toBe('db.users.insertMany([\n{"n": 0}\n])');
  });

  test('long documents are cut', () => {
    const item = documentImport(3);
    const long = { ...item, payload: { kind: 'documents' as const, documents: Array(3).fill('x'.repeat(1_000_000)) } };
    const preview = previewOf(long) ?? '';
    expect(preview.length).toBeLessThan(21_000);
    expect(preview).toContain('…');
    expect(preview.endsWith('// 2 more documents from users.json')).toBe(true);
  });

  test('never reads past the documents it shows', () => {
    const item = documentImport(30);
    const { documents } = item.payload as { documents: string[] };
    Object.defineProperty(documents, 20, { get: () => expect.unreachable('read a document that is not shown') });
    expect(previewOf(item)).toContain('// 10 more documents');
  });

  test('the script lists it after the empty', () => {
    const pending = stageImport(stageTableAction(emptyPending(), 'truncate'), documentImport(1));
    expect(documentScriptPreview([usersBundle(pending)], { 'shop.users': pending })).toBe(
      'db.users.deleteMany({})\ndb.users.insertMany([\n{"n": 0}\n])',
    );
  });
});
