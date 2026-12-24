import { Transaction, type Extension } from '@codemirror/state';
import { EditorView, ViewPlugin } from '@codemirror/view';

// CodeMirror redraws the caret and selection only on a change, so text that moves when its font
// arrives would leave them behind.
const redrawOnFontLoad = (font: string) =>
  ViewPlugin.define((view) => {
    let destroyed = false;
    void document.fonts.load(font).then(
      () => {
        if (destroyed) return;
        view.dispatch({ selection: view.state.selection, annotations: Transaction.addToHistory.of(false) });
      },
      () => {
        // The stack's fallback is already on screen.
      }
    );
    return {
      destroy() {
        destroyed = true;
      },
    };
  });

const build = (fontSize: string, fontFamily: string): Extension => [
  EditorView.theme({
    '&': { fontSize, fontFamily },
    '.cm-scroller': { fontFamily },
    '.cm-panels, .cm-tooltip': { fontFamily: 'var(--font-sans)', fontSize: '0.75rem' },
    '.cm-tooltip.cm-tooltip-autocomplete': { fontSize },
    '.cm-tooltip.cm-tooltip-autocomplete > ul': { fontFamily },
  }),
  redrawOnFontLoad(`${fontSize} ${fontFamily}`),
];

// CodeMirror never unmounts a theme's stylesheet, so editors share one per size and font.
const themes = new Map<string, Extension>();

/**
 * The size and font of code in an editor. They are values, not CSS variables, because CodeMirror
 * re-measures line heights only when its theme changes.
 */
export function codeTextTheme(codeSize: number, fontFamily: string): Extension {
  const key = `${codeSize} ${fontFamily}`;
  let theme = themes.get(key);
  if (!theme) themes.set(key, (theme = build(`${codeSize}px`, fontFamily)));
  return theme;
}
