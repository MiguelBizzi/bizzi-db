import { documentValueParse } from '@db/core';
import type { DocValue } from '@db/shared';
import { openDraft, openTextDraft, type TreeDraft } from '../jsonTree/draft';
import { bsonFormat } from './bsonFormat';
import type { TreePath } from './docTree';

/** What Edit Document… (staged edits included) or Insert as JSON opens. */
export type DocumentEditorRequest =
  | { mode: 'edit'; document: DocValue; readOnly: boolean }
  | { mode: 'insert'; text: string };

export function openDocumentDraft(request: DocumentEditorRequest): TreeDraft {
  return request.mode === 'edit' ? openDraft(bsonFormat, request.document) : openTextDraft(request.text);
}

export function documentDraftText(draft: TreeDraft): string {
  return draft.mode === 'tree' && draft.tree ? bsonFormat.formatText(draft.tree) : draft.text;
}

/** The root is locked because a document cannot become another type; it still takes new fields. */
export function isDocumentPathLocked(mode: DocumentEditorRequest['mode'], path: TreePath): boolean {
  return path.length === 0 || (mode === 'edit' && path[0] === '_id');
}

export interface DocumentSaveActions {
  /** The request on screen; `null` once the editor closed. */
  current: () => DocumentEditorRequest | null;
  /** Throws `DocEditError` for an edit that cannot be staged. */
  stage: (original: DocValue, edited: DocValue) => void;
  insert: (text: string) => Promise<{ error?: string }>;
  close: () => void;
}

/** Resolves to the error to show. An editor that closed while the text was read stages nothing. */
export async function saveDocument(
  request: DocumentEditorRequest,
  text: string,
  { current, stage, insert, close }: DocumentSaveActions,
): Promise<string | null> {
  if (current() !== request) return null;
  if (request.mode === 'insert') {
    const { error } = await insert(text);
    if (error) return error;
    // The insert may outlive its editor, and must not close the one opened since.
    if (current() === request) close();
    return null;
  }
  if (request.readOnly) return null;
  const edited = await documentValueParse(text);
  if (current() !== request) return null;
  stage(request.document, edited);
  close();
  return null;
}
