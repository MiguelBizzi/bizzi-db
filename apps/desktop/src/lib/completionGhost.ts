import {
  acceptCompletion,
  completionStatus,
  insertCompletionText,
  pickedCompletion,
  selectedCompletion,
  type Completion,
} from '@codemirror/autocomplete';
import { Prec, StateField, type EditorState, type Extension } from '@codemirror/state';
import { Decoration, EditorView, WidgetType, keymap } from '@codemirror/view';

/** A completion that knows where its replacement starts, which CodeMirror does not expose. */
export interface GhostCompletion extends Completion {
  apply: string;
  from: number;
}

interface Ghost {
  completion: GhostCompletion;
  from: number;
}

const unquoted = (text: string) => text.replace(/["`[\]]/g, '');

/**
 * What to draw after the typed text to preview accepting `apply`. Suggestions always quote names,
 * so a difference in quotes alone still reads as finishing the word: `cust` + `omer_id`.
 */
export function ghostLabel(typed: string, apply: string): string {
  if (apply.startsWith(typed)) return apply.slice(typed.length);
  const [name, needle] = [unquoted(apply), unquoted(typed)];
  return name.startsWith(needle) ? name.slice(needle.length) : ` → ${apply}`;
}

/** Whether `typed` can still become `apply`, either in full or by its last name. */
export function stillSuggests(typed: string, apply: string): boolean {
  const needle = unquoted(typed).toLowerCase();
  const full = unquoted(apply).toLowerCase();
  return needle !== '' && (full.startsWith(needle) || full.slice(full.lastIndexOf('.') + 1).startsWith(needle));
}

function isGhostCompletion(completion: Completion | null): completion is GhostCompletion {
  return !!completion && typeof completion.apply === 'string' && 'from' in completion;
}

function soleCursor(state: EditorState): number | null {
  const { ranges, main } = state.selection;
  return ranges.length === 1 && main.empty ? main.head : null;
}

const ghostField = StateField.define<Ghost | null>({
  create: () => null,
  update(ghost, tr) {
    const cursor = soleCursor(tr.state);
    if (cursor === null || tr.state.readOnly) return null;

    const selected = selectedCompletion(tr.state);
    if (isGhostCompletion(selected)) {
      if (ghost?.completion === selected && !tr.docChanged) return ghost;
      return { completion: selected, from: selected.from };
    }

    // Each keystroke disables the list until the source answers again. Keeping a ghost that still
    // fits avoids a flicker, and lets a Tab pressed in that gap accept instead of indenting.
    if (!ghost || completionStatus(tr.state) !== 'pending') return null;
    const from = tr.changes.mapPos(ghost.from, -1);
    if (from > cursor || !stillSuggests(tr.state.sliceDoc(from, cursor), ghost.completion.apply)) return null;
    return from === ghost.from ? ghost : { ...ghost, from };
  },
});

class GhostWidget extends WidgetType {
  constructor(private readonly label: string) {
    super();
  }

  eq(other: GhostWidget): boolean {
    return other.label === this.label;
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = 'cm-completionGhost';
    span.setAttribute('aria-hidden', 'true');
    span.textContent = this.label;
    return span;
  }
}

const ghostDecorations = EditorView.decorations.compute([ghostField, 'selection', 'doc'], (state) => {
  const ghost = state.field(ghostField);
  if (!ghost) return Decoration.none;
  const cursor = state.selection.main.head;
  const label = ghostLabel(state.sliceDoc(ghost.from, cursor), ghost.completion.apply);
  if (!label) return Decoration.none;
  return Decoration.set(Decoration.widget({ widget: new GhostWidget(label), side: 1 }).range(cursor));
});

/** Inserts what the ghost shows. Returns false with no suggestion, so Tab goes on to indent. */
export function acceptSuggestion(view: EditorView): boolean {
  const ghost = view.state.field(ghostField, false);
  // acceptCompletion ignores keys for a moment after the list opens; a visible ghost must not.
  if (!ghost) return acceptCompletion(view);
  const { completion, from } = ghost;
  view.dispatch({
    ...insertCompletionText(view.state, completion.apply, from, view.state.selection.main.head),
    annotations: pickedCompletion.of(completion),
  });
  return true;
}

export const completionGhost: Extension = [
  ghostField,
  ghostDecorations,
  Prec.highest(keymap.of([{ key: 'Tab', run: acceptSuggestion }])),
];
