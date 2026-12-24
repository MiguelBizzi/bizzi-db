import type { DocValue } from '@db/shared';
import { scalarText } from '../document/docEdit';
import type { TreePath } from '../document/docTree';
import { MessageError } from '../messageError';
import type { NodeKind, TreeFormat } from './format';
import { addEntry, addItem, renameKey, setAt, valueAt } from './treeEdit';

export interface RowEdit {
  /** The edited node, or the container that gets the new one. */
  path: TreePath;
  adding: boolean;
  /** `null` for array items and the root, which have no key to edit. */
  key: string | null;
  text: string;
  /** Ignored for a value that `editsInText`. */
  kind: NodeKind;
}

/** A one-line input drops line breaks, so a string that has them would lose them there. */
export function editsInText(value: DocValue, format: TreeFormat): boolean {
  return format.kindOf(value) === undefined || (value.t === 'string' && /[\r\n]/.test(value.v));
}

export function startEdit(path: TreePath, tree: DocValue, format: TreeFormat): RowEdit {
  const value = valueAt(tree, path) ?? tree;
  const key = path.at(-1);
  return {
    path,
    adding: false,
    key: typeof key === 'string' ? key : null,
    text: scalarText(value),
    kind: format.kindOf(value) ?? 'string',
  };
}

export function startAdd(path: TreePath, tree: DocValue): RowEdit {
  return { path, adding: true, key: valueAt(tree, path)?.t === 'object' ? '' : null, text: '', kind: 'string' };
}

/** These have no input, so `text` may be left over from another type picked in between. */
const KINDS_WITHOUT_TEXT: ReadonlySet<NodeKind> = new Set(['object', 'array', 'null']);

export function hasTextInput(kind: NodeKind): boolean {
  return !KINDS_WITHOUT_TEXT.has(kind);
}

function editedValue(edit: RowEdit, current: DocValue, format: TreeFormat): DocValue {
  const untouched =
    edit.kind === format.kindOf(current) && (!hasTextInput(edit.kind) || edit.text === scalarText(current));
  return untouched || editsInText(current, format) ? current : format.readValue(edit.text, edit.kind);
}

/** Returns `tree` itself when nothing changed. Throws `MessageError`. */
export function applyRowEdit(edit: RowEdit, tree: DocValue, format: TreeFormat): DocValue {
  const { path, key } = edit;
  if (edit.adding) {
    const value = format.readValue(edit.text, edit.kind);
    return key === null ? addItem(tree, path, value) : addEntry(tree, path, key, value);
  }
  const current = valueAt(tree, path);
  if (current === undefined) return tree;
  const next = setAt(tree, path, editedValue(edit, current, format));
  return key === null ? next : renameKey(next, path, key);
}

export function rowEditError(edit: RowEdit, tree: DocValue, format: TreeFormat): MessageError | null {
  try {
    applyRowEdit(edit, tree, format);
    return null;
  } catch (error) {
    if (error instanceof MessageError) return error;
    throw error;
  }
}

export function isKeyError(error: MessageError): boolean {
  return error.key === 'document.edit.fieldNeedsName' || error.key === 'document.edit.fieldTaken';
}

/** Where the node is once `edit` is applied to `tree`. */
export function committedPath(edit: RowEdit, tree: DocValue): TreePath {
  if (!edit.adding) return edit.key === null ? edit.path : [...edit.path.slice(0, -1), edit.key];
  const container = valueAt(tree, edit.path);
  return [...edit.path, edit.key ?? (container?.t === 'array' ? container.items.length : 0)];
}

export function copyText(value: DocValue, format: TreeFormat): string {
  return value.t === 'string' ? value.v : format.formatText(value);
}
