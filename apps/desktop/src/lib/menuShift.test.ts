import { describe, expect, test } from 'bun:test';
import { menuShift } from './menuShift';

const pane = { left: 50, right: 400 };

describe('menuShift', () => {
  test('leaves a menu that fits where it is', () => {
    expect(menuShift({ left: 100, width: 200 }, pane)).toBe(0);
  });

  test('moves a menu left when the right edge clips it', () => {
    expect(menuShift({ left: 300, width: 200 }, pane)).toBe(-108);
  });

  test('moves a menu right when the left edge clips it', () => {
    expect(menuShift({ left: 20, width: 200 }, pane)).toBe(38);
  });

  test('keeps the start of a menu wider than the pane visible', () => {
    expect(menuShift({ left: 100, width: 500 }, pane)).toBe(-42);
  });
});
