import { expect, test } from 'bun:test';
import { wrappedFocus } from './focusTrap';

test('Tab wraps at both ends and is left alone between them', () => {
  const items = ['a', 'b', 'c'];
  expect(wrappedFocus(items, 'c', false)).toBe('a');
  expect(wrappedFocus(items, 'a', true)).toBe('c');
  expect(wrappedFocus(items, 'b', false)).toBeNull();
  expect(wrappedFocus(items, 'b', true)).toBeNull();
});

test('lost focus comes back to the nearest end', () => {
  expect(wrappedFocus(['a', 'b'], null, false)).toBe('a');
  expect(wrappedFocus(['a', 'b'], null, true)).toBe('b');
  expect(wrappedFocus([], null, false)).toBeNull();
});
