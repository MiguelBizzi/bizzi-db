import type {
  DocValue,
  DocumentOp,
  DocumentOpResult,
  Namespace,
  PendingCellUpdate,
  PendingImport,
  PendingModifications,
} from '@db/shared';
import { tEn, type T } from '../../i18n';
import { localizeInvokeError } from '../rustMessages';
import {
  changePart,
  removeChange,
  sentUpdateRows,
  withoutAppliedChanges,
  type PendingChangeRef,
  type TablePendingBundle,
} from '../pendingChanges';
import { moreFromFile, PREVIEW_CHARS, PREVIEW_ROWS, withoutInsertedDocuments } from '../pendingImport';
import type { StagedSchemaChange } from '../schemaQueue';
import { cellDocValue, MISSING_FIELD, REMOVE_FIELD } from './documentCellCodec';
import { fieldPath } from './collectionTable';
import { DocEditError } from './docEdit';
import { formatEditable } from './docTree';
import { firstImportId } from './importIds';

export const DOCUMENTS_PER_OP = 1000;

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

interface PlannedOp {
  ref: PendingChangeRef;
  op: DocumentOp;
}

/** Every op but the imports, whose documents are too many to copy for a preview. */
function changeOps(bundle: TablePendingBundle, originals: Record<string, DocValue>): PlannedOp[] {
  const { tableId } = bundle;
  const out: PlannedOp[] = [];
  for (const row of sentUpdateRows(bundle)) {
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

function importOps(tableId: string, { id, payload }: PendingImport): PlannedOp[] {
  if (payload.kind !== 'documents') return [];
  const { documents, idPrefix } = payload;
  const out: PlannedOp[] = [];
  for (let at = 0; at < documents.length; at += DOCUMENTS_PER_OP) {
    out.push({
      ref: { kind: 'import', tableId, importId: id },
      op: {
        kind: 'insertMany',
        documents: documents.slice(at, at + DOCUMENTS_PER_OP),
        ...(idPrefix && { firstId: firstImportId(idPrefix, documents.length - at) }),
      },
    });
  }
  return out;
}

/**
 * A collection bundle as the ordered ops `documentsApply` runs, each with the change it applies. An
 * import is several ops with the same ref, after the empty that may come before it.
 */
export function documentOpsForBundle(bundle: TablePendingBundle, originals: Record<string, DocValue>): PlannedOp[] {
  return [
    ...changeOps(bundle, originals),
    ...bundle.imports.flatMap((item) => importOps(bundle.tableId, item)),
  ];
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

/** The first documents, up to the preview limits; one that is too long on its own is cut. */
function previewDocuments(documents: string[]): string[] {
  const shown: string[] = [];
  let room = PREVIEW_CHARS;
  for (const text of documents.slice(0, PREVIEW_ROWS)) {
    if (text.length > room) return shown.length > 0 ? shown : [`${text.slice(0, room)}…`];
    shown.push(text);
    room -= text.length;
  }
  return shown;
}

const insertManyPreview = (ns: Namespace, shown: string[]) =>
  `${collectionExpr(ns)}.insertMany([\n${shown.join(',\n')}\n])`;

function importPreview(ns: Namespace, { payload, fileName }: PendingImport): string | null {
  if (payload.kind !== 'documents') return null;
  const shown = previewDocuments(payload.documents);
  const left = payload.documents.length - shown.length;
  const preview = insertManyPreview(ns, shown);
  return left > 0 ? `${preview}\n// ${moreFromFile(left, 'document', fileName)}` : preview;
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
    case 'insertMany':
      return insertManyPreview(ns, previewDocuments(op.documents));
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
  if (ref.kind === 'import') {
    const item = bundle.imports.find((candidate) => candidate.id === ref.importId);
    return item ? importPreview(namespaceOf(bundle), item) : null;
  }
  const ops = changeOps(bundle, pendingByTable[bundle.tableId]?.documentOriginals ?? {});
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
    ...bundles.flatMap((bundle) => [
      ...changeOps(bundle, pendingByTable[bundle.tableId]?.documentOriginals ?? {}).map(({ op }) =>
        documentOpPreview(namespaceOf(bundle), op),
      ),
      ...bundle.imports.flatMap((item) => importPreview(namespaceOf(bundle), item) ?? []),
    ]),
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

/** How many documents of an import the op stored; `null` when the server did not say. */
export function documentsInserted(op: DocumentOp, result: DocumentOpResult): number | null {
  if (op.kind !== 'insertMany') return 0;
  return result.affected ?? (result.ok ? op.documents.length : null);
}

/** `affected` of the import's failed op is null when the server did not say what it stored. */
function importError(
  error: string,
  { payload }: PendingImport,
  stored: number,
  affected: number | null | undefined,
  t: T,
): string {
  if (affected == null) return `${t('document.apply.maybeInserted')} ${error}`;
  // Only a document of this import has such an id, so one was stored by an attempt whose reply was lost.
  const prefix = payload.kind === 'documents' && payload.idPrefix;
  if (prefix && error.includes('E11000') && error.includes(`_id: ObjectId('${prefix}`)) {
    return `${t('document.apply.alreadyInserted')} ${error}`;
  }
  return stored > 0 ? `${t('document.apply.partlyInserted', { count: stored })} ${error}` : error;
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
 * failed one and those never attempted stay. An import also loses what its
 * failed op inserted, so that a retry does not insert it twice. `results` is shorter than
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
  const inserted = new Map<string, number>();
  results.forEach((result, i) => {
    const ref = refs[i];
    if (ref.kind === 'import') {
      const count = result.affected ?? (result.ok ? DOCUMENTS_PER_OP : 0);
      inserted.set(ref.importId, (inserted.get(ref.importId) ?? 0) + count);
    }
    if (!result.ok) {
      const error = applyError(result.error, t);
      const item = ref.kind === 'import' && sent.imports?.find(({ id }) => id === ref.importId);
      failure ??= item ? importError(error, item, inserted.get(item.id) ?? 0, result.affected, t) : error;
      return;
    }
    if (ref.kind === 'import') return;
    const part = changePart(sent, ref);
    next = withoutAppliedChanges(next, part);
    if (ref.kind === 'update') next = rebasedOriginal(next, ref, part.updates);
    // An edit of a deleted document can never match again.
    if (ref.kind === 'delete') next = removeChange(next, { ...ref, kind: 'update' });
  });
  for (const [importId, count] of inserted) next = withoutInsertedDocuments(next, importId, count);
  return { pending: next, failure };
}
