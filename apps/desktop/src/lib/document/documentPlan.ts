import type {
  DocValue,
  DocumentOp,
  DocumentOpResult,
  Namespace,
  PendingCellUpdate,
  PendingModifications,
} from '@db/shared';
import { tEn, type T } from '../../i18n';
import { localizeInvokeError } from '../rustMessages';
import { changePart, removeChange, withoutAppliedChanges, type PendingChangeRef, type TablePendingBundle } from '../pendingChanges';
import type { StagedSchemaChange } from '../schemaQueue';
import { cellDocValue, MISSING_FIELD, REMOVE_FIELD } from './documentCellCodec';
import { fieldPath } from './collectionTable';
import { DocEditError } from './docEdit';
import { formatEditable } from './docTree';

type Entries = [string, DocValue][];

/**
 * `entries` with the field at `path` set, or removed when `value` is null.
 * Missing objects on the way are created; a field on the way that holds
 * anything but an object is refused, as MongoDB's `$set` refuses it.
 */
function setField(entries: Entries, path: string[], value: DocValue | null, column: string, depth = 0): Entries {
  const key = path[depth];
  const at = entries.findIndex(([k]) => k === key);
  if (depth === path.length - 1) {
    if (value === null) return at === -1 ? entries : entries.filter((_, i) => i !== at);
    return at === -1 ? [...entries, [key, value]] : entries.map((entry, i) => (i === at ? [key, value] : entry));
  }
  const current = at === -1 ? undefined : entries[at][1];
  if (current !== undefined && current.t !== 'object') {
    if (value === null) return entries;
    const parent = path.slice(0, depth + 1).join('.');
    throw new DocEditError('document.edit.notAnObject', { parent, column });
  }
  if (current === undefined && value === null) return entries;
  const child: DocValue = { t: 'object', entries: setField(current?.entries ?? [], path, value, column, depth + 1) };
  return at === -1 ? [...entries, [key, child]] : entries.map((entry, i) => (i === at ? [key, child] : entry));
}

/**
 * `original` with staged cells applied: existing keys change in place, new
 * keys follow in staging order. A dotted column (an expanded field) writes
 * inside its object unless the document has that literal top-level key.
 * Throws `DocEditError` when a field on the path is not an object.
 */
export function applyCells(original: DocValue, cells: readonly PendingCellUpdate[]): DocValue {
  let entries: Entries = original.t === 'object' ? [...original.entries] : [];
  for (const cell of cells) {
    const value = cellDocValue(cell.newValue);
    const removed = value === MISSING_FIELD || value === REMOVE_FIELD;
    // The loaded document decides, so a later cell cannot turn a literal key into a path.
    const path = fieldPath(original, cell.columnName);
    entries = setField(entries, path, removed ? null : (value as DocValue), cell.columnName);
  }
  return { t: 'object', entries };
}

/** A collection bundle as the ordered ops `documentsApply` runs, each with the change it applies. */
export function documentOpsForBundle(
  bundle: TablePendingBundle,
  originals: Record<string, DocValue>,
): { ref: PendingChangeRef; op: DocumentOp }[] {
  const { tableId } = bundle;
  const out: { ref: PendingChangeRef; op: DocumentOp }[] = [];
  for (const row of bundle.updateRows) {
    const original = originals[row.rowId];
    // Every staged document edit stores its snapshot; without one there is no guard to send.
    if (!original) continue;
    out.push({
      ref: { kind: 'update', tableId, rowId: row.rowId },
      op: {
        kind: 'replace',
        original: formatEditable(original),
        replacement: formatEditable(applyCells(original, row.cells)),
      },
    });
  }
  for (const row of bundle.deletes) {
    const rowId = String(row.primaryKeyValue);
    out.push({ ref: { kind: 'delete', tableId, rowId }, op: { kind: 'delete', ids: [rowId] } });
  }
  if (bundle.tableAction === 'truncate') {
    out.push({ ref: { kind: 'truncate', tableId }, op: { kind: 'deleteAll' } });
  } else if (bundle.tableAction === 'drop') {
    out.push({ ref: { kind: 'drop', tableId }, op: { kind: 'drop' } });
  }
  return out;
}

const SHELL_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function collectionExpr(ns: Namespace): string {
  return SHELL_IDENTIFIER.test(ns.collection)
    ? `db.${ns.collection}`
    : `db.getCollection(${JSON.stringify(ns.collection)})`;
}

/**
 * The `_id` value inside a document's editable text. `formatEditable` puts each
 * top-level field on its own line at two spaces and nested ones deeper, and
 * escapes newlines inside strings, so a line of exactly two spaces then a quote
 * starts a top-level field.
 */
function topLevelIdText(text: string): string | null {
  const marker = '\n  "_id": ';
  const start = text.indexOf(marker);
  if (start === -1) return null;
  const rest = text.slice(start + marker.length);
  const end = rest.search(/,\n {2}"|\n\}$/);
  return end === -1 ? null : rest.slice(0, end);
}

export function documentOpPreview(ns: Namespace, op: DocumentOp): string {
  const coll = collectionExpr(ns);
  switch (op.kind) {
    case 'replace': {
      const id = topLevelIdText(op.original);
      const filter = id === null ? op.original : `{ _id: ${id} }`;
      return `${coll}.replaceOne(${filter}, ${op.replacement})`;
    }
    case 'delete':
      return op.ids.length === 1
        ? `${coll}.deleteOne({ _id: ${op.ids[0]} })`
        : `${coll}.deleteMany({ _id: { $in: [${op.ids.join(', ')}] } })`;
    case 'deleteAll':
      return `${coll}.deleteMany({})`;
    case 'drop':
      return `${coll}.drop()`;
  }
}

const namespaceOf = (bundle: TablePendingBundle): Namespace => ({
  database: bundle.schema,
  collection: bundle.tableName,
});

/** The drawer's per-change preview for a collection bundle; null when the change is not staged. */
export function documentChangePreview(
  bundle: TablePendingBundle,
  ref: PendingChangeRef,
  pendingByTable: Record<string, PendingModifications>,
): string | null {
  const ops = documentOpsForBundle(bundle, pendingByTable[bundle.tableId]?.documentOriginals ?? {});
  const match = ops.find((item) => sameRef(item.ref, ref));
  return match ? documentOpPreview(namespaceOf(bundle), match.op) : null;
}

/** Every staged change in apply order: row changes first, then collection changes. */
export function documentScriptPreview(
  bundles: TablePendingBundle[],
  pendingByTable: Record<string, PendingModifications>,
  schemaChanges: readonly StagedSchemaChange[] = [],
): string {
  return [
    ...bundles.flatMap((bundle) =>
      documentOpsForBundle(bundle, pendingByTable[bundle.tableId]?.documentOriginals ?? {}).map(({ op }) =>
        documentOpPreview(namespaceOf(bundle), op),
      ),
    ),
    ...schemaChanges.filter((change) => change.document).map((change) => change.sql),
  ].join('\n');
}

export function sameRef(a: PendingChangeRef, b: PendingChangeRef): boolean {
  if (a.kind !== b.kind || a.tableId !== b.tableId) return false;
  if (a.kind === 'insert' && b.kind === 'insert') return a.tempId === b.tempId;
  if (a.kind === 'import' && b.kind === 'import') return a.importId === b.importId;
  if ((a.kind === 'update' || a.kind === 'delete') && (b.kind === 'update' || b.kind === 'delete')) {
    return a.rowId === b.rowId;
  }
  return true;
}

// The Rust session's conflict text advises reloading, which suits an
// immediate save; a staged edit keeps its load-time snapshot, so reloading the
// grid alone would fail the guard again.
const SERVER_CONFLICT = 'The document changed on the server after it was loaded.';

function applyError(error: string | null | undefined, t: T): string {
  if (!error) return t('document.apply.failed');
  return error.startsWith(SERVER_CONFLICT) ? t('document.apply.stagedConflict') : localizeInvokeError(error, t);
}

/** The replace guard must match the stored document, which now has `applied` in it. */
function rebasedOriginal(
  pending: PendingModifications,
  ref: PendingChangeRef & { kind: 'update' },
  applied: PendingCellUpdate[],
): PendingModifications {
  if (!pending.updates.some((cell) => String(cell.primaryKeyValue) === ref.rowId)) return removeChange(pending, ref);
  const original = pending.documentOriginals?.[ref.rowId];
  if (!original) return pending;
  return {
    ...pending,
    documentOriginals: { ...pending.documentOriginals, [ref.rowId]: applyCells(original, applied) },
  };
}

/**
 * Staging after `documentsApply`: each op that succeeded is removed, the
 * failed one and those never attempted stay. `results` is shorter than
 * `refs` when apply stopped at a failure. `sent` is staging as apply read it,
 * so edits staged since then stay.
 */
export function remainingAfterApply(
  pending: PendingModifications,
  refs: PendingChangeRef[],
  results: DocumentOpResult[],
  t: T = tEn,
  sent: PendingModifications = pending,
): { pending: PendingModifications; failure: string | null } {
  let next = pending;
  let failure: string | null = null;
  results.forEach((result, i) => {
    if (!result.ok) {
      failure ??= applyError(result.error, t);
      return;
    }
    const ref = refs[i];
    const part = changePart(sent, ref);
    next = withoutAppliedChanges(next, part);
    if (ref.kind === 'update') next = rebasedOriginal(next, ref, part.updates);
    // An edit of a deleted document can never match again.
    if (ref.kind === 'delete') next = removeChange(next, { ...ref, kind: 'update' });
  });
  return { pending: next, failure };
}
