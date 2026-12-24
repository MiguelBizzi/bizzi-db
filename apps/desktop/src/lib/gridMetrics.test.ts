import { describe, expect, test } from 'bun:test';
import { CODE_SIZE } from './appearance/preferences';
import { documentRowHeight, gridMetrics } from './gridMetrics';

const SIZES = Array.from({ length: CODE_SIZE.max - CODE_SIZE.min + 1 }, (_, i) => CODE_SIZE.min + i);
const LINE_HEIGHT = 1 / 0.75;

describe('gridMetrics', () => {
  test('is the original geometry at the default size', () => {
    expect(gridMetrics(12)).toEqual({ fontSize: 12, rowHeight: 36, headerHeight: 37, typeCharWidth: 5.6 });
  });

  test.each([
    [10, 33, 34],
    [20, 48, 49],
  ])('at %d rows are %d and the header %d', (size, rowHeight, headerHeight) => {
    expect(gridMetrics(size)).toMatchObject({ fontSize: size, rowHeight, headerHeight });
  });

  test.each(SIZES)('heights are whole numbers that hold a line of text and its icons at %d', (size) => {
    const { rowHeight, headerHeight } = gridMetrics(size);
    expect(Number.isInteger(rowHeight)).toBe(true);
    expect(Number.isInteger(headerHeight)).toBe(true);
    expect(rowHeight).toBeGreaterThan(Math.max(size * LINE_HEIGHT, 16) + 8);
  });
});

describe('documentRowHeight', () => {
  test('is 28 at the default size and grows with it', () => {
    expect(documentRowHeight(12)).toBe(28);
    expect(documentRowHeight(10)).toBe(25);
    expect(documentRowHeight(20)).toBe(40);
  });

  test.each(SIZES)('is a whole number that holds a line of text and the toggle at %d', (size) => {
    expect(Number.isInteger(documentRowHeight(size))).toBe(true);
    expect(documentRowHeight(size)).toBeGreaterThan(Math.max(size * LINE_HEIGHT, 16) + 4);
  });
});
