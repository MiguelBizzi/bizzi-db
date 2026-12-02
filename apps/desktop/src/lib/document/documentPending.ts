import type { DocValue, PendingModifications } from '@db/shared';
import { rowDocument } from './collectionTable';
import { DocEditError } from './docEdit';
import { cellDocValue, MISSING_FIELD, REMOVE_FIELD } from './documentCellCodec';
import { documentId, formatEditable, previewText } from './docTree';

// The exact text of `ID_CHANGED` in `crates/mongo/src/session.rs`, so staging and applying refuse alike.
const ID_CHANGED = '_id cannot be changed. Insert a copy and delete the original instead.';

function idText(doc: DocValue): string {
  const id = documentId(doc);
  if (!id) throw new DocEditError('The loaded document has no _id, so it cannot be replaced.');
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
  return upsertCell(withSnapshot(pending, rowId, doc), rowId, columnName, oldValue, newValue);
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
  if (original.t !== 'object') throw new DocEditError('The loaded value is not a document.');
  if (edited.t !== 'object') throw new DocEditError('A document must be an object, such as { name: "Ada" }.');
  const rowId = idText(original);
  const editedId = documentId(edited);
  if (editedId && formatEditable(editedId) !== rowId) throw new DocEditError(ID_CHANGED);

  let next = withSnapshot(pending, rowId, original);
  const before = new Map(original.entries);
  const after = new Map(edited.entries);
  for (const [key, value] of edited.entries) {
    if (key === '_id') continue;
    const old = before.get(key);
    if (old && formatEditable(old) === formatEditable(value)) continue;
    next = upsertCell(next, rowId, key, old ?? MISSING_FIELD, value);
  }
  for (const [key, old] of original.entries) {
    if (key === '_id' || after.has(key)) continue;
    next = upsertCell(next, rowId, key, old, REMOVE_FIELD);
  }
  return next;
}

/** How Pending Changes shows a staged document cell. */
export function documentValueLabel(value: unknown): string {
  const cell = cellDocValue(value);
  if (cell === MISSING_FIELD) return '(no field)';
  if (cell === REMOVE_FIELD) return '(field removed)';
  return previewText(cell as DocValue);
}
