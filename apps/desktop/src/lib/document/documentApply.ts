import type {
  CollectionSchema,
  DocumentOp,
  DocumentOpResult,
  Namespace,
  PendingModifications,
} from '@db/shared';
import { tEn, type T } from '../../i18n';
import { emptyPending, stageTableAction, type PendingChangeRef, type TablePendingBundle } from '../pendingChanges';
import type { StagedSchemaChange } from '../schemaQueue';
import { withoutCollectionSchemaOps } from './collectionStructure';
import { documentOpsForBundle, remainingAfterApply, sameRef } from './documentPlan';

export interface DocumentApplyEffects {
  findCollection: (tableId: string) => CollectionSchema | undefined;
  /** Staging as it was when apply started; it holds the replace guards. */
  pending: (tableId: string) => PendingModifications;
  documentsApply: (ns: Namespace, ops: DocumentOp[]) => Promise<DocumentOpResult[]>;
  /** False once the connection may have moved; what is left is then not sent. */
  canSend: () => boolean;
  stage: (tableId: string, update: (pending: PendingModifications) => PendingModifications) => void;
  /** Purges dropped collections, closes their tabs, bumps revisions and refreshes history. */
  settle: (outcome: { touched: string[]; dropped: CollectionSchema[] }) => Promise<void>;
  reloadSchema: () => Promise<unknown>;
}

export interface DocumentApplyResult {
  applied: number;
  failure: string | null;
  dropped: Namespace[];
  /** Changes held back because `canSend` turned false. */
  unsent: number;
}

const nsOf = (collection: CollectionSchema): Namespace => ({
  database: collection.database,
  collection: collection.name,
});

export function missingCollectionFailure(tableId: string, t: T = tEn): string {
  return t('document.apply.collectionGone', { id: tableId });
}

/**
 * Applies collection bundles in drawer order, one `documentsApply` call per
 * collection, and stops at the first failed op (`only` limits it to one
 * change). What succeeded leaves staging; the rest stays for another try.
 * Once a drop has succeeded the sidebar must be reloaded even if a later
 * bundle throws, but that reload must not hide the error that stopped apply.
 */
export async function runDocumentApply(
  bundles: TablePendingBundle[],
  only: PendingChangeRef | null,
  effects: DocumentApplyEffects,
  t: T = tEn,
): Promise<DocumentApplyResult> {
  let applied = 0;
  let failure: string | null = null;
  let unsent = 0;
  const touched: string[] = [];
  const dropped: CollectionSchema[] = [];
  let thrown = false;
  try {
    for (const bundle of bundles) {
      const collection = effects.findCollection(bundle.tableId);
      if (!collection) {
        failure = missingCollectionFailure(bundle.tableId, t);
        break;
      }
      const planned = documentOpsForBundle(
        bundle,
        effects.pending(bundle.tableId).documentOriginals ?? {},
      ).filter((item) => !only || sameRef(item.ref, only));
      if (planned.length === 0) continue;
      if (!effects.canSend()) {
        unsent += planned.length;
        continue;
      }
      const refs = planned.map((item) => item.ref);
      const results = await effects.documentsApply(
        nsOf(collection),
        planned.map((item) => item.op),
      );
      const sent = effects.pending(bundle.tableId);
      effects.stage(bundle.tableId, (current) => remainingAfterApply(current, refs, results, t, sent).pending);
      const succeeded = results.filter((result) => result.ok).length;
      applied += succeeded;
      if (succeeded > 0) touched.push(bundle.tableId);
      if (planned.some((item, i) => item.op.kind === 'drop' && results[i]?.ok)) {
        dropped.push(collection);
      }
      failure = remainingAfterApply(sent, refs, results, t).failure;
      if (failure) break;
    }
  } catch (error) {
    thrown = true;
    throw error;
  } finally {
    try {
      await effects.settle({ touched, dropped });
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
  return { applied, failure, dropped: dropped.map(nsOf), unsent };
}

/** Edits staged after a drop, or left behind by approving only the drop, target nothing now. */
export function withoutDroppedCollections(
  pendingByTable: Record<string, PendingModifications>,
  droppedIds: ReadonlySet<string>,
): Record<string, PendingModifications> {
  return Object.fromEntries(Object.entries(pendingByTable).filter(([tableId]) => !droppedIds.has(tableId)));
}

export function documentApplyStatus(applied: number, only: PendingChangeRef | null, t: T = tEn): string | null {
  if (applied === 0) return null;
  return only
    ? t('lib.document.applied.single')
    : t('lib.document.applied.many', { count: applied, changes: String(applied) });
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
