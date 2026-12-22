import { describe, expect, test } from 'bun:test';
import { heldChoice, menuEntry, menuKey, staysInMenu } from './menuKeys';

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

describe('menuEntry', () => {
  const plain = { altKey: false, ctrlKey: false, metaKey: false };

  test('the arrows, Home and End take the focus into a menu opened with the mouse', () => {
    expect(['ArrowDown', 'Home'].map((key) => menuEntry({ ...plain, key }))).toEqual(['first', 'first']);
    expect(['ArrowUp', 'End'].map((key) => menuEntry({ ...plain, key }))).toEqual(['last', 'last']);
  });

  test('other keys and shortcuts go where they went', () => {
    for (const key of ['Escape', 'Tab', 'Enter', ' ', 'ArrowLeft', 'ArrowRight', 'a', 'F5']) {
      expect(menuEntry({ ...plain, key })).toBeUndefined();
    }
    for (const modifier of ['altKey', 'ctrlKey', 'metaKey']) {
      expect(menuEntry({ ...plain, key: 'ArrowDown', [modifier]: true })).toBeUndefined();
    }
  });
});

describe('staysInMenu', () => {
  test('the keys of the menu and other plain keys do not reach what is under it', () => {
    for (const key of ['ArrowDown', 'Enter', 'Escape', 'a', 'Delete']) expect(staysInMenu(key)).toBe(true);
  });

  test('the window still gets the function and browser keys', () => {
    for (const key of ['F3', 'F5', 'F11', 'BrowserRefresh', 'BrowserBack']) expect(staysInMenu(key)).toBe(false);
  });
});

describe('heldChoice', () => {
  const enter = (repeat: boolean) => ({ key: 'Enter', repeat });

  test('an Enter held since the choice is ignored until it is pressed again', () => {
    const held = heldChoice();
    expect(held.ignores(enter(false))).toBe(false);
    held.chosen();
    expect([held.ignores(enter(true)), held.ignores(enter(true))]).toEqual([true, true]);
    expect(held.ignores(enter(false))).toBe(false);
    expect(held.ignores(enter(true))).toBe(false);
  });

  test('other keys can be held after a choice', () => {
    const held = heldChoice();
    held.chosen();
    expect(held.ignores({ key: 'ArrowDown', repeat: true })).toBe(false);
  });
});
