import type { DocValue, PendingModifications } from '@db/shared';
import { tEn, type T } from '../../i18n';
import { fieldPath, rowDocument } from './collectionTable';
import { DocEditError } from './docEdit';
import { cellDocValue, MISSING_FIELD, REMOVE_FIELD } from './documentCellCodec';
import { documentId, formatEditable, formatShell, previewText } from './docTree';
import { applyCells } from './documentPlan';

function idText(doc: DocValue): string {
  const id = documentId(doc);
  if (!id) throw new DocEditError('errors.rust.noIdReplace');
  return formatEditable(id);
}

function withSnapshot(pending: PendingModifications, rowId: string, doc: DocValue): PendingModifications {
  if (pending.documentOriginals?.[rowId]) return pending;
  return { ...pending, documentOriginals: { ...pending.documentOriginals, [rowId]: doc } };
}

function upsertCell(
  pending: PendingModifications,
  rowId: string,
  columnName: string,
  oldValue: unknown,
  newValue: unknown,
): PendingModifications {
  const updates = [...pending.updates];
  const existing = updates.findIndex((u) => String(u.primaryKeyValue) === rowId && u.columnName === columnName);
  if (existing !== -1) updates[existing] = { ...updates[existing], newValue };
  else updates.push({ rowId, primaryKeyValue: rowId, columnName, oldValue, newValue });
  return { ...pending, updates };
}

/** Stages a grid cell edit on a collection row; the row's document is kept as the replace guard. */
export function stageDocumentCell(
  pending: PendingModifications,
  row: Record<string, unknown>,
  columnName: string,
  oldValue: unknown,
  newValue: unknown,
): PendingModifications {
  const doc = rowDocument(row);
  const rowId = idText(doc);
  const withDoc = withSnapshot(pending, rowId, doc);
  const snapshot = withDoc.documentOriginals?.[rowId] ?? doc;
  // A later child edit must come after this value in staging order, or the parent would overwrite it on apply.
  const next = upsertCell(dropChildCells(withDoc, rowId, snapshot, columnName), rowId, columnName, oldValue, newValue);
  // Refuses here, not at apply, an edit inside a field that is not an object.
  applyCells(next.documentOriginals?.[rowId] ?? doc, cellsOf(next, rowId));
  return next;
}

const cellsOf = (pending: PendingModifications, rowId: string) =>
  pending.updates.filter((u) => String(u.primaryKeyValue) === rowId);

/** Staged edits inside `key` (an expanded field), which a new value for `key` replaces. */
function dropChildCells(pending: PendingModifications, rowId: string, snapshot: DocValue, key: string): PendingModifications {
  // Compared as resolved paths, so a literal `a.b` key (one step) is not inside `a`.
  const parent = fieldPath(snapshot, key);
  const inside = (name: string) => {
    const path = fieldPath(snapshot, name);
    return path.length > parent.length && parent.every((step, i) => path[i] === step);
  };
  const updates = pending.updates.filter((u) => String(u.primaryKeyValue) !== rowId || !inside(u.columnName));
  return updates.length === pending.updates.length ? pending : { ...pending, updates };
}

export function stageDocumentDeletes(
  pending: PendingModifications,
  rows: Record<string, unknown>[],
): PendingModifications {
  const staged = new Set(pending.deletes.map((row) => String(row.primaryKeyValue)));
  const deletes = [...pending.deletes];
  for (const row of rows) {
    const doc = rowDocument(row);
    const rowId = idText(doc);
    if (staged.has(rowId)) continue;
    staged.add(rowId);
    const rowData = Object.fromEntries(doc.t === 'object' ? doc.entries : []);
    deletes.push({ rowId, primaryKeyValue: rowId, rowData });
  }
  return { ...pending, deletes };
}

export function deleteStaged(doc: DocValue, pending: PendingModifications): boolean {
  const id = documentId(doc);
  if (!id) return false;
  const rowId = formatEditable(id);
  return pending.deletes.some((row) => String(row.primaryKeyValue) === rowId);
}

/**
 * Stages Edit Document… as cell edits: one per top-level field changed or
 * added, and a removal per field left out. `original` is the document the
 * editor opened on, with any edits already staged applied.
 */
export function stageDocumentReplace(
  pending: PendingModifications,
  original: DocValue,
  edited: DocValue,
): PendingModifications {
  if (original.t !== 'object') throw new DocEditError('document.edit.notADocument');
  if (edited.t !== 'object') throw new DocEditError('document.edit.mustBeObject');
  const rowId = idText(original);
  const editedId = documentId(edited);
  if (editedId && formatEditable(editedId) !== rowId) throw new DocEditError('errors.rust.idChanged');

  let next = withSnapshot(pending, rowId, original);
  const snapshot = next.documentOriginals?.[rowId] ?? original;
  const before = new Map(original.entries);
  const after = new Map(edited.entries);
  // Pending Changes shows the loaded value as "before", not one with staged child edits applied.
  const loaded = new Map(snapshot.t === 'object' ? snapshot.entries : []);
  for (const [key, value] of edited.entries) {
    if (key === '_id') continue;
    const old = before.get(key);
    if (old && formatEditable(old) === formatEditable(value)) continue;
    // A staged cell named `a.b` writes inside the object `a` unless the loaded document has the literal key.
    if (!old && key.includes('.')) throw new DocEditError('document.edit.dottedKey', { key });
    next = upsertCell(dropChildCells(next, rowId, snapshot, key), rowId, key, loaded.get(key) ?? MISSING_FIELD, value);
  }
  for (const [key] of original.entries) {
    if (key === '_id' || after.has(key)) continue;
    next = upsertCell(dropChildCells(next, rowId, snapshot, key), rowId, key, loaded.get(key) ?? MISSING_FIELD, REMOVE_FIELD);
  }
  return next;
}

/** How Pending Changes shows a staged document cell. */
export function documentValueLabel(value: unknown, t: T = tEn): string {
  const cell = cellDocValue(value);
  if (cell === MISSING_FIELD) return t('document.cell.noField');
  if (cell === REMOVE_FIELD) return t('document.cell.fieldRemoved');
  return previewText(cell as DocValue, undefined, t);
}

/** `doc` with its row's staged cell edits applied: what the grid row and Edit Document show. */
export function shownDocument(doc: DocValue, pending: PendingModifications): DocValue {
  const id = documentId(doc);
  if (!id) return doc;
  const rowId = formatEditable(id);
  const cells = cellsOf(pending, rowId);
  return cells.length > 0 ? applyCells(pending.documentOriginals?.[rowId] ?? doc, cells) : doc;
}

/** A grid row's document as the user sees it, which Copy Document and the clone actions start from. */
export function shownRowDocument(row: Record<string, unknown>, pending: PendingModifications): DocValue {
  return shownDocument(rowDocument(row), pending);
}

/** The text Copy Document puts on the clipboard: the shown document, pasteable into mongosh. */
export function documentCopyText(doc: DocValue, pending: PendingModifications): string {
  return formatShell(shownDocument(doc, pending), { forPaste: true });
}

/** The notice for staged edits that staging a value for `field` dropped, which the user may not have seen. */
export function replacedEditsNotice(
  before: PendingModifications,
  after: PendingModifications,
  field: string,
  t: T = tEn,
): string | null {
  const cellKey = (u: PendingModifications['updates'][number]) => JSON.stringify([String(u.primaryKeyValue), u.columnName]);
  const kept = new Set(after.updates.map(cellKey));
  const dropped = before.updates.filter((u) => !kept.has(cellKey(u))).length;
  if (dropped === 0) return null;
  return t('document.edit.replaced', { count: dropped, amount: String(dropped), field });
}
