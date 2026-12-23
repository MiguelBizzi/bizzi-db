import { describe, expect, test } from 'bun:test';
import { focusReturner, menuFocusTarget } from './focusReturn';

const element = (name: string, log: string[], holder: unknown = null) => ({
  isConnected: true,
  focus: () => void log.push(name),
  parentElement: { closest: () => holder },
});

describe('focusReturner', () => {
  test('focuses the element that had the focus', () => {
    const log: string[] = [];
    focusReturner(element('button', log) as unknown as HTMLElement)();
    expect(log).toEqual(['button']);
  });

  test('falls back to the focusable parent when the element is gone', () => {
    const log: string[] = [];
    const input = element('cell editor', log, element('grid', log));
    const restore = focusReturner(input as unknown as HTMLElement);
    input.isConnected = false;
    restore();
    expect(log).toEqual(['grid']);
  });

  test('does nothing when there is nowhere to return', () => {
    expect(() => focusReturner(null)()).not.toThrow();
  });
});

describe('menuFocusTarget', () => {
  const grid = element('grid', []) as unknown as HTMLElement;
  const button = element('button', [], grid) as unknown as HTMLElement;

  test('is the button of a field', () => {
    expect(menuFocusTarget(button, false)).toBe(button);
  });

  test('is the grid around a cell editor, whose button goes away as the menu closes', () => {
    expect(menuFocusTarget(button, true)).toBe(grid);
  });
});
