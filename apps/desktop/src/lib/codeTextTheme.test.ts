import { describe, expect, test } from 'bun:test';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { codeTextTheme } from './codeTextTheme';

const FIRA = '"Fira Code Variable", ui-monospace, monospace';

const rules = (size: number, family: string) =>
  EditorState.create({ extensions: codeTextTheme(size, family) })
    .facet(EditorView.styleModule)
    .map((module) => module.getRules())
    .join('\n');

const ruleFor = (css: string, selector: string) =>
  css.split('\n').find((rule) => rule.includes(selector)) ?? '';

describe('codeTextTheme', () => {
  test('sets the size and the font on the editor', () => {
    const css = rules(15, FIRA);
    expect(css).toMatch(/^\.\S+ \{font-size: 15px; font-family: "Fira Code Variable", ui-monospace, monospace;\}$/m);
    expect(ruleFor(css, '.cm-scroller')).toContain(`font-family: ${FIRA};`);
  });

  test('the autocomplete list uses the code font and size', () => {
    const css = rules(15, FIRA);
    expect(ruleFor(css, '.cm-tooltip.cm-tooltip-autocomplete {')).toContain('font-size: 15px;');
    expect(ruleFor(css, '.cm-tooltip.cm-tooltip-autocomplete > ul')).toContain(`font-family: ${FIRA};`);
  });

  test('other tooltips and panels keep the interface font and size', () => {
    const css = rules(15, FIRA);
    const rule = ruleFor(css, '.cm-panels');
    expect(rule).toContain('.cm-tooltip');
    expect(rule).toContain('font-family: var(--font-sans);');
    expect(rule).toContain('font-size: 0.75rem;');
  });

  test('is one extension per size and font, so CodeMirror re-measures only on a change', () => {
    expect(codeTextTheme(15, FIRA)).toBe(codeTextTheme(15, FIRA));
    expect(codeTextTheme(16, FIRA)).not.toBe(codeTextTheme(15, FIRA));
    expect(codeTextTheme(15, 'monospace')).not.toBe(codeTextTheme(15, FIRA));
  });
});
