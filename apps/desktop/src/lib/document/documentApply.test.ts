import { describe, expect, test } from 'bun:test';
import type {
  CollectionSchema,
  DocumentOp,
  DocumentOpResult,
  Namespace,
  PendingModifications,
} from '@db/shared';
import { emptyPending, flattenPending, stageTableAction, type TablePendingBundle } from '../pendingChanges';
import type { ImportedCounts } from '../import/importedCounts';
import { stageImport } from '../pendingImport';
import type { StagedSchemaChange } from '../schemaQueue';
import { stagedIndexDrop } from './collectionStructure';
import {
  documentApplyStatus,
  documentSchemaStep,
  missingCollectionFailure,
  runDocumentApply,
  stageCollectionAction,
  withoutDroppedCollections,
  type DocumentApplyEffects,
} from './documentApply';
import { translatorFor } from '../../i18n';

const collection = (name: string): CollectionSchema => ({
  id: `shop.${name}`,
  database: 'shop',
  name,
  kind: 'collection',
  capped: false,
  indexes: [],
});

const users = collection('users');
const orders = collection('orders');

const deleting = (...ids: string[]): PendingModifications => ({
  ...emptyPending(),
  deletes: ids.map((id) => ({ rowId: id, primaryKeyValue: id, rowData: {} })),
});

const dropping = (): PendingModifications => stageTableAction(emptyPending(), 'drop');

const importing = (count: number, pending = emptyPending()): PendingModifications =>
  stageImport(pending, {
    id: 'i1',
    fileName: 'users.json',
    rowCount: count,
    columns: [],
    sample: [],
    payload: { kind: 'documents', documents: Array.from({ length: count }, (_, n) => `{"n": ${n}}`) },
  });

function bundles(pending: Record<string, PendingModifications>): TablePendingBundle[] {
  return flattenPending(pending, [], 'shop');
}

interface Harness {
  effects: DocumentApplyEffects;
  calls: { ns: Namespace; ops: DocumentOp[] }[];
  staged: Record<string, PendingModifications>;
  log: string[];
  counts: ImportedCounts[];
}

function harness(
  pending: Record<string, PendingModifications>,
  results: (ns: Namespace, ops: DocumentOp[]) => DocumentOpResult[] | Error,
  options: {
    collections?: CollectionSchema[];
    reload?: () => Promise<void>;
    canSend?: () => boolean;
  } = {},
): Harness {
  const collections = options.collections ?? [users, orders];
  const calls: Harness['calls'] = [];
  const staged = { ...pending };
  const log: string[] = [];
  const counts: ImportedCounts[] = [];
  const effects: DocumentApplyEffects = {
    findCollection: (id) => collections.find((c) => c.id === id),
    pending: (id) => pending[id] ?? emptyPending(),
    documentsApply: async (ns, ops) => {
      calls.push({ ns, ops });
      const out = results(ns, ops);
      if (out instanceof Error) throw out;
      return out;
    },
    canSend: options.canSend ?? (() => true),
    stage: (id, update) => {
      staged[id] = update(staged[id] ?? emptyPending());
    },
    settle: async ({ touched, dropped, counts: settled }) => {
      counts.push(settled);
      log.push(`settle touched=${touched.join(',')} dropped=${dropped.map((c) => c.id).join(',')}`);
    },
    reloadSchema: async () => {
      log.push('reload');
      await options.reload?.();
    },
  };
  return { effects, calls, staged, log, counts };
}

const ok = (ops: DocumentOp[]) => ops.map(() => ({ ok: true }));

describe('runDocumentApply', () => {
  test('applies each bundle and unstages what succeeded', async () => {
    const pending = { 'shop.users': deleting('1', '2') };
    const h = harness(pending, (_ns, ops) => ok(ops));
    const result = await runDocumentApply(bundles(pending), null, h.effects);
    expect(result).toMatchObject({ applied: 2, failure: null, dropped: [], unsent: 0 });
    expect(h.calls[0].ns).toEqual({ database: 'shop', collection: 'users' });
    expect(h.staged['shop.users'].deletes).toEqual([]);
    expect(h.log).toEqual(['settle touched=shop.users dropped=']);
  });

  test('a delete staged while the apply is running stays', async () => {
    const pending = { 'shop.users': deleting('1') };
    const h = harness(pending, (_, ops) => {
      h.staged['shop.users'] = deleting('1', '2');
      return ops.map(() => ({ ok: true }));
    });
    await runDocumentApply(bundles(pending), null, h.effects);
    expect(h.staged['shop.users'].deletes.map((row) => row.rowId)).toEqual(['2']);
  });

  test('only runs the one change it was asked for', async () => {
    const pending = { 'shop.users': deleting('1', '2') };
    const h = harness(pending, (_ns, ops) => ok(ops));
    const result = await runDocumentApply(bundles(pending), { kind: 'delete', tableId: 'shop.users', rowId: '2' }, h.effects);
    expect(result.applied).toBe(1);
    expect(h.calls[0].ops).toEqual([{ kind: 'delete', ids: ['2'] }]);
    expect(h.staged['shop.users'].deletes.map((d) => d.rowId)).toEqual(['1']);
  });

  test('stops at a missing collection with a failure', async () => {
    const pending = { 'shop.gone': deleting('1'), 'shop.users': deleting('1') };
    const h = harness(pending, (_ns, ops) => ok(ops));
    const result = await runDocumentApply(bundles(pending), null, h.effects);
    expect(result.failure).toBe(missingCollectionFailure('shop.gone'));
    expect(h.calls).toEqual([]);
  });

  test('stops at the first failed op and reports it', async () => {
    const pending = { 'shop.users': deleting('1'), 'shop.orders': deleting('9') };
    const h = harness(pending, (ns) =>
      ns.collection === 'users' ? [{ ok: false, error: 'boom' }] : [{ ok: true }],
    );
    const result = await runDocumentApply(bundles(pending), null, h.effects);
    expect(result).toMatchObject({ applied: 0, failure: 'boom', dropped: [], unsent: 0 });
    expect(h.calls).toHaveLength(1);
    expect(h.log).toEqual(['settle touched= dropped=']);
  });

  test('sends nothing more once the connection may have moved, and settles what ran', async () => {
    const pending = { 'shop.users': deleting('1'), 'shop.orders': deleting('8', '9') };
    let here = true;
    const h = harness(
      pending,
      (_ns, ops) => {
        here = false;
        return ok(ops);
      },
      { canSend: () => here },
    );
    const result = await runDocumentApply(bundles(pending), null, h.effects);
    expect(h.calls.map((call) => call.ns.collection)).toEqual(['users']);
    expect(result).toMatchObject({ applied: 1, failure: null, dropped: [], unsent: 2 });
    expect(h.staged['shop.orders']).toEqual(pending['shop.orders']);
    expect(h.log).toEqual(['settle touched=shop.users dropped=']);
  });

  test('counts what a failure leaves unsent once the connection may have moved', async () => {
    const pending = { 'shop.users': deleting('1'), 'shop.orders': deleting('8', '9') };
    for (const answer of [[{ ok: false, error: 'boom' }], new Error('boom')]) {
      let here = true;
      const h = harness(
        pending,
        () => {
          here = false;
          return answer;
        },
        { canSend: () => here },
      );
      const result = await runDocumentApply(bundles(pending), null, h.effects);
      expect(result).toMatchObject({ applied: 0, failure: 'boom', dropped: [], unsent: 2 });
      expect(h.calls).toHaveLength(1);
    }
  });

  test('a successful drop is settled and reloads the schema', async () => {
    const pending = { 'shop.users': dropping() };
    const h = harness(pending, (_ns, ops) => ok(ops));
    const result = await runDocumentApply(bundles(pending), null, h.effects);
    expect(result.dropped).toEqual([{ database: 'shop', collection: 'users' }]);
    expect(h.log).toEqual(['settle touched=shop.users dropped=shop.users', 'reload']);
  });

  test('a later bundle throwing after a drop still settles and reloads, and keeps its error', async () => {
    const pending = { 'shop.users': dropping(), 'shop.orders': deleting('9') };
    const h = harness(pending, (ns, ops) => (ns.collection === 'orders' ? new Error('network down') : ok(ops)));
    await expect(runDocumentApply(bundles(pending), null, h.effects)).rejects.toThrow('network down');
    expect(h.log).toEqual(['settle touched=shop.users dropped=shop.users', 'reload']);
  });

  test('a reload error does not replace the error already propagating', async () => {
    const pending = { 'shop.users': dropping(), 'shop.orders': deleting('9') };
    const h = harness(
      pending,
      (ns, ops) => (ns.collection === 'orders' ? new Error('network down') : ok(ops)),
      { reload: async () => Promise.reject(new Error('reload failed')) },
    );
    await expect(runDocumentApply(bundles(pending), null, h.effects)).rejects.toThrow('network down');
  });

  test('a reload error surfaces when nothing else failed', async () => {
    const pending = { 'shop.users': dropping() };
    const h = harness(pending, (_ns, ops) => ok(ops), {
      reload: async () => Promise.reject(new Error('reload failed')),
    });
    await expect(runDocumentApply(bundles(pending), null, h.effects)).rejects.toThrow('reload failed');
  });

  test('no drop, no reload', async () => {
    const pending = { 'shop.users': deleting('1') };
    const h = harness(pending, () => new Error('network down'));
    await expect(runDocumentApply(bundles(pending), null, h.effects)).rejects.toThrow('network down');
    expect(h.log).toEqual(['settle touched= dropped=']);
  });
});

describe('applying an import', () => {
  const inserted = (ops: DocumentOp[]) =>
    ops.map((op) => ({ ok: true, affected: op.kind === 'insertMany' ? op.documents.length : 1 }));

  test('applied counts one per import, not one per op', async () => {
    const pending = { 'shop.users': importing(2500, deleting('1')) };
    const h = harness(pending, (_ns, ops) => inserted(ops));
    const result = await runDocumentApply(bundles(pending), null, h.effects);
    expect(h.calls[0].ops).toHaveLength(4);
    expect(result).toEqual({ applied: 2, imported: 1, inserted: 2500, failure: null, dropped: [], unsent: 0 });
    expect(h.counts).toEqual([{ 'shop.users': { inserted: 2500, emptied: false } }]);
    expect(h.staged['shop.users'].imports).toEqual([]);
  });

  test('a partly inserted collection is refreshed', async () => {
    const pending = { 'shop.users': importing(10) };
    const h = harness(pending, () => [{ ok: false, affected: 4, error: 'boom' }]);
    const result = await runDocumentApply(bundles(pending), null, h.effects);
    expect(result).toEqual({
      applied: 0,
      imported: 0,
      inserted: 4,
      failure: '4 documents were saved. The rest are still in Pending Changes. boom',
      dropped: [],
      unsent: 0,
    });
    expect(h.counts).toEqual([{ 'shop.users': { inserted: 4, emptied: false } }]);
    expect(h.staged['shop.users'].imports?.[0].rowCount).toBe(6);
    expect(h.log).toEqual(['settle touched=shop.users dropped=']);
  });

  test('an import that stops in its second op is not applied, but is refreshed', async () => {
    const pending = { 'shop.users': importing(2500) };
    const h = harness(pending, () => [{ ok: true, affected: 1000 }, { ok: false, affected: 0, error: 'boom' }]);
    const result = await runDocumentApply(bundles(pending), null, h.effects);
    expect(result.applied).toBe(0);
    expect(h.log).toEqual(['settle touched=shop.users dropped=']);
  });

  test('refreshes when the number inserted is not known, and not when it is none', async () => {
    const pending = { 'shop.users': importing(10) };
    for (const [affected, touched] of [[null, 'shop.users'], [0, '']] as const) {
      const h = harness(pending, () => [{ ok: false, affected, error: 'boom' }]);
      await runDocumentApply(bundles(pending), null, h.effects);
      expect(h.log).toEqual([`settle touched=${touched} dropped=`]);
    }
  });

  test('the counts say when the collection was emptied first', async () => {
    const pending = { 'shop.users': importing(10, stageTableAction(emptyPending(), 'truncate')) };
    const stopped = harness(pending, () => [{ ok: true, affected: 7 }, { ok: false, affected: 0, error: 'boom' }]);
    await runDocumentApply(bundles(pending), null, stopped.effects);
    expect(stopped.counts).toEqual([{ 'shop.users': { inserted: 0, emptied: true } }]);
    const done = harness(pending, (_ns, ops) => inserted(ops));
    await runDocumentApply(bundles(pending), null, done.effects);
    expect(done.counts).toEqual([{ 'shop.users': { inserted: 10, emptied: true } }]);
  });

  test('an import never sent counts once', async () => {
    const pending = { 'shop.users': deleting('1'), 'shop.orders': importing(2500) };
    let here = true;
    const h = harness(
      pending,
      (_ns, ops) => {
        here = false;
        return inserted(ops);
      },
      { canSend: () => here },
    );
    expect((await runDocumentApply(bundles(pending), null, h.effects)).unsent).toBe(1);
  });

  test('the rest of a failed import is not reported as unsent', async () => {
    const pending = { 'shop.users': importing(2500) };
    let here = true;
    const h = harness(
      pending,
      () => {
        here = false;
        return [{ ok: false, affected: null, error: 'boom' }];
      },
      { canSend: () => here },
    );
    expect((await runDocumentApply(bundles(pending), null, h.effects)).unsent).toBe(0);
  });
});

describe('withoutDroppedCollections', () => {
  test('removes staging for dropped collections only', () => {
    const pending = { 'shop.users': deleting('1'), 'shop.orders': deleting('2') };
    expect(withoutDroppedCollections(pending, new Set(['shop.users']))).toEqual({ 'shop.orders': deleting('2') });
  });
});

describe('missingCollectionFailure', () => {
  test('names the collection and says to discard', () => {
    expect(missingCollectionFailure('shop.gone')).toBe('shop.gone: Collection no longer exists. Discard its changes.');
  });
});

describe('documentApplyStatus', () => {
  const changes = (applied: number) => ({ applied, imported: 0, inserted: 0 });
  test('nothing applied has no status', () => {
    expect(documentApplyStatus({ applied: 0, imported: 0, inserted: 3 }, null)).toBeNull();
  });
  test('a single approve says the change applied', () => {
    expect(documentApplyStatus(changes(1), { kind: 'drop', tableId: 'shop.users' })).toBe('Change applied');
  });
  test('approve all counts', () => {
    expect(documentApplyStatus(changes(1), null)).toBe('Applied 1 change');
    expect(documentApplyStatus(changes(3), null)).toBe('Applied 3 changes');
  });
  test('an import says how many documents it inserted', () => {
    const only = { kind: 'import', tableId: 'shop.users', importId: 'i1' } as const;
    expect(documentApplyStatus({ applied: 1, imported: 1, inserted: 3 }, only)).toBe('3 documents inserted');
    expect(documentApplyStatus({ applied: 1, imported: 1, inserted: 1 }, null)).toBe('1 document inserted');
    expect(documentApplyStatus({ applied: 3, imported: 1, inserted: 2500 }, null)).toBe(
      'Applied 2 changes, 2,500 documents inserted',
    );
  });
});

describe('documentSchemaStep', () => {
  const dropIndex: StagedSchemaChange = { ...stagedIndexDrop(users, 'a_1'), connectionId: 'c1' };
  const otherIndex: StagedSchemaChange = { ...stagedIndexDrop(orders, 'b_1'), connectionId: 'c1' };

  test('skipped after a row failure', () => {
    expect(documentSchemaStep([dropIndex], 'c1', { failure: 'boom', dropped: [] })).toBeNull();
  });
  test('skips ops on collections that were just dropped', () => {
    const rows = { failure: null, dropped: [{ database: 'shop', collection: 'users' }] };
    expect(documentSchemaStep([dropIndex, otherIndex], 'c1', rows)).toEqual([otherIndex]);
    expect(documentSchemaStep([dropIndex], 'c1', rows)).toBeNull();
  });
  test('runs everything when nothing was dropped', () => {
    expect(documentSchemaStep([dropIndex], 'c1', { failure: null, dropped: [] })).toEqual([dropIndex]);
  });
});

describe('stageCollectionAction', () => {
  test('replaces the collection staging with the action', () => {
    const pending = { 'shop.users': deleting('1'), 'shop.orders': deleting('2') };
    const next = stageCollectionAction(pending, 'shop.users', 'truncate');
    expect(next['shop.users']).toEqual(stageTableAction(emptyPending(), 'truncate'));
    expect(next['shop.orders']).toBe(pending['shop.orders']);
  });
  test('stages on a collection with nothing staged', () => {
    expect(stageCollectionAction({}, 'shop.users', 'drop')).toEqual({ 'shop.users': dropping() });
  });
});

describe('documentApplyStatus localized', () => {
  test('plural forms in Portuguese', () => {
    const pt = translatorFor('pt-BR').t;
    expect(documentApplyStatus({ applied: 1, imported: 0, inserted: 0 }, null, pt)).toBe('1 alteração aplicada');
    expect(documentApplyStatus({ applied: 3, imported: 0, inserted: 0 }, null, pt)).toBe('3 alterações aplicadas');
  });
});

describe('missingCollectionFailure localized', () => {
  test('names the collection id in the reader locale', () => {
    expect(missingCollectionFailure('shop.users')).toBe('shop.users: Collection no longer exists. Discard its changes.');
    expect(missingCollectionFailure('shop.users', translatorFor('pt-BR').t)).toBe(
      'shop.users: a coleção não existe mais. Descarte as alterações dela.',
    );
  });
});
