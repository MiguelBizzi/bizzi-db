import { describe, expect, test } from 'bun:test';
import { CODE_SIZE } from './appearance/preferences';
import { documentRowHeight, gridMetrics } from './gridMetrics';

const SIZES = Array.from({ length: CODE_SIZE.max - CODE_SIZE.min + 1 }, (_, i) => CODE_SIZE.min + i);
const LINE_HEIGHT = 1 / 0.75;

describe('gridMetrics', () => {
  test.each(SIZES)('heights are whole numbers that hold a line of text and its icons at %d', (size) => {
    const { rowHeight, headerHeight } = gridMetrics(size);
    expect(Number.isInteger(rowHeight)).toBe(true);
    expect(Number.isInteger(headerHeight)).toBe(true);
    expect(rowHeight).toBeGreaterThan(Math.max(size * LINE_HEIGHT, 16) + 8);
  });
});

describe('documentRowHeight', () => {
  test.each(SIZES)('is a whole number that holds a line of text and the toggle at %d', (size) => {
    expect(Number.isInteger(documentRowHeight(size))).toBe(true);
    expect(documentRowHeight(size)).toBeGreaterThan(Math.max(size * LINE_HEIGHT, 16) + 4);
  });
});
