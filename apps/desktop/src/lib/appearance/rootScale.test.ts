import { describe, expect, test } from 'bun:test';
import { rootScale } from './rootScale';

describe('rootScale', () => {
  test.each([
    ['16px', 1],
    ['20px', 1.25],
    ['14.6667px', 14.6667 / 16],
  ])('a root font size of %s scales by %d', (fontSize, scale) => {
    expect(rootScale(() => fontSize)).toBe(scale);
  });

  test.each(['', 'medium', '0px'])('falls back to 1 for %p', (fontSize) => {
    expect(rootScale(() => fontSize)).toBe(1);
  });
});
