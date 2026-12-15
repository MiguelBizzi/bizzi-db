import type { Completion, CompletionSource } from '@codemirror/autocomplete';
import type { ShellCompletion, ShellCompletionType } from '../../lib/document/shellComplete';

const COMPLETION_TYPE: Record<ShellCompletionType, string> = {
  collection: 'class',
  method: 'method',
  operator: 'keyword',
  field: 'property',
  keyword: 'keyword',
};

function toCompletion(option: ShellCompletion): Completion {
  const { caret, apply } = option;
  return {
    label: option.label,
    type: COMPLETION_TYPE[option.type],
    detail: option.detail,
    boost: option.boost,
    apply:
      caret === undefined || apply === undefined
        ? apply
        : (view, _completion, from, to) =>
            view.dispatch({
              changes: { from, to, insert: apply },
              selection: { anchor: from + caret },
              userEvent: 'input.complete',
            }),
  };
}

type Complete = (
  text: string,
  caret: number,
) => Promise<{ from: number; options: ShellCompletion[] } | null> | { from: number; options: ShellCompletion[] } | null;

export function shellCompletionSource(complete: Complete): CompletionSource {
  return async (context) => {
    const found = await complete(context.state.doc.toString(), context.pos);
    if (!found) return null;
    if (found.from === context.pos && !context.explicit && !/[.$({,]\s*$/.test(context.state.sliceDoc(0, context.pos))) {
      return null;
    }
    return {
      from: found.from,
      // The completions are already filtered and ranked; CodeMirror's fuzzy matcher would also
      // reject the quoted form of a field path.
      filter: false,
      options: found.options.map(toCompletion),
    };
  };
}
