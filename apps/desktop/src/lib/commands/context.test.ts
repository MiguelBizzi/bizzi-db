import { describe, expect, test } from 'bun:test';
import { isTextInputTarget, TEXT_INPUT_SELECTOR } from './context';

const NON_TEXT_INPUT_TYPES = ['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file', 'image'];
const SELECTOR =
  'input' +
  NON_TEXT_INPUT_TYPES.map((type) => `:not([type=${type}])`).join('') +
  ', textarea, select, [contenteditable="true"], .cm-content';

describe('TEXT_INPUT_SELECTOR', () => {
  test('excludes checkboxes and radios, so a focused row checkbox is not typing', () => {
    expect(TEXT_INPUT_SELECTOR).toContain(':not([type=checkbox])');
    expect(TEXT_INPUT_SELECTOR).toContain(':not([type=radio])');
  });
});

describe('isTextInputTarget', () => {
  test('null is not a text input', () => {
    expect(isTextInputTarget(null)).toBe(false);
  });

  test('true when closest matches the text input selector', () => {
    const el = { closest: (selector: string) => (selector === SELECTOR ? {} : null) };
    expect(isTextInputTarget(el)).toBe(true);
  });

  test('false when the element only matches a bare input selector (e.g. a checkbox)', () => {
    const checkbox = { closest: (selector: string) => (selector === 'input' ? {} : null) };
    expect(isTextInputTarget(checkbox)).toBe(false);
  });

  test('false when closest returns null', () => {
    expect(isTextInputTarget({ closest: () => null })).toBe(false);
  });
});
