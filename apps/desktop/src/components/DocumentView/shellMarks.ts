import { Prec, RangeSetBuilder } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { shellTokenMarks, type ShellMarkClass } from '../../lib/document/shellHighlight';

const MARKS: Record<ShellMarkClass, Decoration> = {
  keyword: Decoration.mark({ class: 'cm-shell-keyword' }),
  function: Decoration.mark({ class: 'cm-shell-function' }),
  type: Decoration.mark({ class: 'cm-shell-type' }),
};

function build(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  for (const { from, to, cls } of shellTokenMarks(view.state.doc.toString())) builder.add(from, to, MARKS[cls]);
  return builder.finish();
}

const plugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = build(view);
    }
    update(update: ViewUpdate) {
      if (update.docChanged) this.decorations = build(update.view);
    }
  },
  { decorations: (value) => value.decorations },
);

const theme = EditorView.baseTheme({
  '.cm-shell-keyword': { color: 'var(--syntax-keyword)', fontWeight: '500' },
  '.cm-shell-function': { color: 'var(--syntax-function)' },
  '.cm-shell-type': { color: 'var(--syntax-type)' },
});

// Higher-precedence decorations render as the inner span, so these colours win over the grammar's
// highlight classes on the same word.
export const shellMarks = [Prec.high(plugin), theme];
