import type { DocValue } from '@db/shared';
import type { MessageError } from '../messageError';
import type { TreeFormat } from './format';
import { TreeParseError } from './parseJson';
import { sameTree } from './treeEdit';

export interface TreeDraft {
  mode: 'tree' | 'text';
  /** What opened. `null` when it could not be read as a tree. */
  initial: DocValue | null;
  tree: DocValue | null;
  text: string;
  /** The tree `text` stands for; `null` once the text has been typed in. */
  textTree: DocValue | null;
  error: MessageError | null;
}

export type SaveResult = { kind: 'unchanged' } | { kind: 'save'; tree: DocValue } | { kind: 'invalid'; draft: TreeDraft };

function parseError(error: unknown): TreeParseError {
  if (error instanceof TreeParseError) return error;
  throw error;
}

export function openDraft(format: TreeFormat, value: unknown): TreeDraft {
  try {
    const tree = format.toTree(value);
    return { mode: 'tree', initial: tree, tree, text: '', textTree: null, error: null };
  } catch (error) {
    return { ...openTextDraft(format.rawText(value)), error: parseError(error) };
  }
}

export function openTextDraft(text: string): TreeDraft {
  return { mode: 'text', initial: null, tree: null, text, textTree: null, error: null };
}

/** Throws in Text mode, where the text is what gets saved and the edit would be lost. */
export function editTree(draft: TreeDraft, tree: DocValue): TreeDraft {
  if (draft.mode === 'text') throw new Error('The tree cannot be edited in Text mode');
  return { ...draft, tree, error: null };
}

export function editText(draft: TreeDraft, text: string): TreeDraft {
  return { ...draft, text, textTree: null, error: null };
}

export function showText(draft: TreeDraft, format: TreeFormat): TreeDraft {
  const { mode, tree, textTree } = draft;
  if (mode === 'text' || tree === null) return draft;
  const text = textTree && sameTree(textTree, tree) ? draft.text : format.formatText(tree);
  return { ...draft, mode: 'text', text, textTree: tree };
}

export async function showTree(draft: TreeDraft, format: TreeFormat): Promise<TreeDraft> {
  if (draft.mode === 'tree') return draft;
  try {
    const tree = draft.textTree ?? (await format.parseText(draft.text));
    return { ...draft, mode: 'tree', tree, textTree: tree, error: null };
  } catch (error) {
    return { ...draft, error: parseError(error) };
  }
}

/** The draft to keep once `result`, asked for from `asked`, arrives: typing since then wins. */
export function settledDraft(current: TreeDraft, asked: TreeDraft, result: TreeDraft): TreeDraft {
  return current === asked ? result : current;
}

export async function draftToSave(draft: TreeDraft, format: TreeFormat): Promise<SaveResult> {
  const read = await showTree(draft, format);
  if (read.mode === 'text' || read.tree === null) return { kind: 'invalid', draft: read };
  if (read.initial && sameTree(read.initial, read.tree)) return { kind: 'unchanged' };
  return { kind: 'save', tree: read.tree };
}
