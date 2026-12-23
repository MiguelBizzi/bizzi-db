import { describe, expect, test } from 'bun:test';
import { radioTarget } from './radioGroup';

describe('radioTarget', () => {
  test.each([
    ['ArrowRight', 0, 1],
    ['ArrowDown', 1, 2],
    ['ArrowLeft', 2, 1],
    ['ArrowUp', 1, 0],
    ['Home', 2, 0],
    ['End', 0, 2],
  ])('%s moves from %i to %i', (key, from, to) => {
    expect(radioTarget(key, from, 3)).toBe(to);
  });

  test('wraps at both ends', () => {
    expect(radioTarget('ArrowRight', 2, 3)).toBe(0);
    expect(radioTarget('ArrowLeft', 0, 3)).toBe(2);
  });

  test('leaves other keys alone', () => {
    for (const key of ['Enter', ' ', 'Tab', 'Escape', 'a']) expect(radioTarget(key, 0, 3)).toBeNull();
  });
});
