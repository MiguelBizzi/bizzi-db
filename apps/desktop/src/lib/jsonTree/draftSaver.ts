import { MessageError } from '../messageError';
import { draftToSave, type TreeDraft } from './draft';
import type { TreeFormat } from './format';

export interface DraftSaverHost {
  format: TreeFormat;
  /** The value that opened. */
  original: unknown;
  /** The draft on screen; `null` once nothing may be saved (the dialog closed or became read-only). */
  current(): TreeDraft | null;
  onInvalid(draft: TreeDraft): void;
  onSave(value: unknown): void;
  onClose(): void;
}

/**
 * Reading the text can take a while (the server parses it for MongoDB), so a result counts only
 * while the draft it was read from is still the one on screen.
 */
export function draftSaver({ format, original, current, onInvalid, onSave, onClose }: DraftSaverHost) {
  let saving: TreeDraft | null = null;

  return async (): Promise<void> => {
    const asked = current();
    if (asked === null || asked === saving) return;
    saving = asked;
    try {
      const result = await draftToSave(asked, format);
      if (current() !== asked) return;
      if (result.kind === 'invalid') {
        onInvalid(result.draft);
        return;
      }
      if (result.kind === 'save') {
        let value: unknown;
        try {
          value = format.fromTree(result.tree, original);
        } catch (error) {
          if (!(error instanceof MessageError)) throw error;
          onInvalid({ ...asked, error });
          return;
        }
        onSave(value);
      }
      onClose();
    } finally {
      if (saving === asked) saving = null;
    }
  };
}
