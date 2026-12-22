import { describe, expect, test } from 'bun:test';
import { menuKey } from './menuKeys';

const at = (index: number, more: Partial<Parameters<typeof menuKey>[1]> = {}) => ({
  index,
  count: 3,
  hasSubmenu: false,
  inSubmenu: false,
  ...more,
});

describe('menuKey', () => {
  test('the arrows go around the items, and Home and End to the ends', () => {
    expect([0, 1, 2].map((index) => menuKey('ArrowDown', at(index)))).toEqual([1, 2, 0]);
    expect([0, 1, 2].map((index) => menuKey('ArrowUp', at(index)))).toEqual([2, 0, 1]);
    expect(menuKey('Home', at(2))).toBe(0);
    expect(menuKey('End', at(0))).toBe(2);
  });

  test('without a focused item the arrows start at an end, and without items they do nothing', () => {
    expect(menuKey('ArrowDown', at(-1))).toBe(0);
    expect(menuKey('ArrowUp', at(-1))).toBe(2);
    for (const key of ['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter']) {
      expect(menuKey(key, at(-1, { count: 0 }))).toBeUndefined();
    }
  });

  test('Enter and Space choose, or open the submenu as the right arrow does', () => {
    for (const key of ['Enter', ' ']) {
      expect(menuKey(key, at(0))).toBe('choose');
      expect(menuKey(key, at(0, { hasSubmenu: true }))).toBe('submenu');
    }
    expect(menuKey('ArrowRight', at(0, { hasSubmenu: true }))).toBe('submenu');
    expect(menuKey('ArrowRight', at(0))).toBeUndefined();
  });

  test('Escape leaves one menu at a time, and Tab all of them', () => {
    expect(menuKey('Escape', at(0))).toBe('close');
    expect(menuKey('Escape', at(0, { inSubmenu: true }))).toBe('back');
    expect(menuKey('ArrowLeft', at(0, { inSubmenu: true }))).toBe('back');
    expect(menuKey('ArrowLeft', at(0))).toBeUndefined();
    expect(menuKey('Tab', at(0, { inSubmenu: true }))).toBe('close');
  });

  test('other keys are left alone', () => {
    expect(menuKey('a', at(0))).toBeUndefined();
  });
});
