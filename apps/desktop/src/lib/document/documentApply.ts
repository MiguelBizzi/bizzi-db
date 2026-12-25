import type {
  CollectionSchema,
  DocumentOp,
  DocumentOpResult,
  Namespace,
  PendingModifications,
} from '@db/shared';
import { tEn, type T } from '../../i18n';
import { changeKey, emptyPending, stageTableAction, type PendingChangeRef, type TablePendingBundle } from '../pendingChanges';
import type { ImportedCounts } from '../import/importedCounts';
import type { StagedSchemaChange } from '../schemaQueue';
import { invokeErrorMessage } from '../invokeError';
import { withoutCollectionSchemaOps } from './collectionStructure';
import { documentOpsForBundle, documentsInserted, remainingAfterApply, sameRef } from './documentPlan';

export interface DocumentApplyEffects {
  findCollection: (tableId: string) => CollectionSchema | undefined;
  /** Staging as it was when apply started; it holds the replace guards. */
  pending: (tableId: string) => PendingModifications;
  documentsApply: (ns: Namespace, ops: DocumentOp[]) => Promise<DocumentOpResult[]>;
  /** False once the connection may have moved; what is left is then not sent. */
  canSend: () => boolean;
  stage: (tableId: string, update: (pending: PendingModifications) => PendingModifications) => void;
  /** Adds imported documents to the counts, purges dropped collections, closes their tabs, bumps revisions and refreshes history. */
  settle: (outcome: { touched: string[]; dropped: CollectionSchema[]; counts: ImportedCounts }) => Promise<void>;
  reloadSchema: () => Promise<unknown>;
}

export interface DocumentApplyResult {
  applied: number;
  /** How many of `applied` are imports. */
  imported: number;
  /** Documents that imports stored, also one that stopped midway. */
  inserted: number;
  failure: string | null;
  dropped: Namespace[];
  /** Changes not sent while `canSend` was false, also after a failure. */
  unsent: number;
}

const nsOf = (collection: CollectionSchema): Namespace => ({
  database: collection.database,
  collection: collection.name,
});

/** An import is several ops with one ref, so changes are counted by ref. */
const changesIn = (refs: PendingChangeRef[]) => new Set(refs.map(changeKey));

/** Whether the op may have changed the collection: a failed insert can store part of its documents. */
const mayHaveWritten = (ref: PendingChangeRef, result: DocumentOpResult) =>
  result.ok || (ref.kind === 'import' && result.affected !== 0);

export function missingCollectionFailure(tableId: string, t: T = tEn): string {
  return t('document.apply.collectionGone', { id: tableId });
}

/**
 * Applies collection bundles in drawer order, one `documentsApply` call per
 * collection, and stops at the first failed op (`only` limits it to one
 * change). What succeeded leaves staging; the rest stays for another try.
 * A rejected call counts as such a failure once `canSend` is false, so that the changes after it are
 * still counted. Once a drop has succeeded the sidebar must be reloaded even if a later
 * bundle throws, but that reload must not hide the error that stopped apply.
 */
export async function runDocumentApply(
  bundles: TablePendingBundle[],
  only: PendingChangeRef | null,
  effects: DocumentApplyEffects,
  t: T = tEn,
): Promise<DocumentApplyResult> {
  let applied = 0;
  let imported = 0;
  let inserted = 0;
  const counts: ImportedCounts = {};
  let failure: string | null = null;
  let unsent = 0;
  const touched: string[] = [];
  const dropped: CollectionSchema[] = [];
  let thrown = false;
  try {
    for (const bundle of bundles) {
      if (failure && effects.canSend()) break;
      const collection = effects.findCollection(bundle.tableId);
      if (!collection) {
        failure ??= missingCollectionFailure(bundle.tableId, t);
        continue;
      }
      const planned = documentOpsForBundle(
        bundle,
        effects.pending(bundle.tableId).documentOriginals ?? {},
      ).filter((item) => !only || sameRef(item.ref, only));
      if (planned.length === 0) continue;
      const refs = planned.map((item) => item.ref);
      if (!effects.canSend()) {
        unsent += changesIn(refs).size;
        continue;
      }
      let results: DocumentOpResult[];
      try {
        results = await effects.documentsApply(
          nsOf(collection),
          planned.map((item) => item.op),
        );
      } catch (error) {
        if (effects.canSend()) throw error;
        failure = invokeErrorMessage(error, t('app.errors.applyChangeFailed'), t);
        continue;
      }
      const sent = effects.pending(bundle.tableId);
      effects.stage(bundle.tableId, (current) => remainingAfterApply(current, refs, results, t, sent).pending);
      const succeeded = results.filter((result) => result.ok).length;
      const left = changesIn(refs.slice(succeeded));
      const finished = [...changesIn(refs)].filter((key) => !left.has(key));
      applied += finished.length;
      if (planned.some(({ op }) => op.kind === 'insertMany')) {
        imported += bundle.imports.filter(({ id: importId }) =>
          finished.includes(changeKey({ kind: 'import', tableId: bundle.tableId, importId })),
        ).length;
        const stored = results.reduce((total, result, i) => total + (documentsInserted(planned[i].op, result) ?? 0), 0);
        inserted += stored;
        counts[bundle.tableId] = {
          inserted: stored,
          emptied: planned.some(({ op }, i) => op.kind === 'deleteAll' && results[i]?.ok === true),
        };
      }
      if (results.some((result, i) => mayHaveWritten(refs[i], result))) touched.push(bundle.tableId);
      if (planned.some((item, i) => item.op.kind === 'drop' && results[i]?.ok)) {
        dropped.push(collection);
      }
      failure = remainingAfterApply(sent, refs, results, t).failure;
      if (failure && !effects.canSend()) {
        unsent += changesIn(refs).size - changesIn(refs.slice(0, results.length)).size;
      }
    }
  } catch (error) {
    thrown = true;
    throw error;
  } finally {
    try {
      await effects.settle({ touched, dropped, counts });
    } finally {
      if (dropped.length > 0) {
        try {
          await effects.reloadSchema();
        } catch (error) {
          if (!thrown) throw error;
        }
      }
    }
  }
  return { applied, imported, inserted, failure, dropped: dropped.map(nsOf), unsent };
}

/** Edits staged after a drop, or left behind by approving only the drop, target nothing now. */
export function withoutDroppedCollections(
  pendingByTable: Record<string, PendingModifications>,
  droppedIds: ReadonlySet<string>,
): Record<string, PendingModifications> {
  return Object.fromEntries(Object.entries(pendingByTable).filter(([tableId]) => !droppedIds.has(tableId)));
}

export function documentApplyStatus(
  { applied, imported, inserted }: Pick<DocumentApplyResult, 'applied' | 'imported' | 'inserted'>,
  only: PendingChangeRef | null,
  t: T = tEn,
): string | null {
  if (applied === 0) return null;
  const others = applied - imported;
  const parts: string[] = [];
  if (others > 0) {
    parts.push(
      only
        ? t('lib.document.applied.single')
        : t('lib.document.applied.many', { count: others, changes: String(others) }),
    );
  }
  if (inserted > 0) parts.push(t('document.apply.inserted', { count: inserted }));
  return parts.join(', ');
}

/**
 * The collection schema changes Approve-all runs after the document step, or
 * `null` to skip it: after a document failure, or when every change targeted
 * a collection that step dropped.
 */
export function documentSchemaStep(
  collectionChanges: StagedSchemaChange[],
  connectionId: string,
  rows: Pick<DocumentApplyResult, 'failure' | 'dropped'>,
): StagedSchemaChange[] | null {
  if (rows.failure) return null;
  const remaining = withoutCollectionSchemaOps(collectionChanges, connectionId, rows.dropped);
  return remaining.length === 0 ? null : remaining;
}

export function stageCollectionAction(
  pendingByTable: Record<string, PendingModifications>,
  collectionId: string,
  action: 'truncate' | 'drop',
): Record<string, PendingModifications> {
  return {
    ...pendingByTable,
    [collectionId]: stageTableAction(pendingByTable[collectionId] || emptyPending(), action),
  };
}
