import { describe, expect, test } from 'bun:test';
import { focusReturner, isSettingsDismissKey, workspaceFocusReturner } from './dismiss';

const target = (text: boolean) => ({ closest: () => (text ? {} : null) }) as unknown as EventTarget;

describe('isSettingsDismissKey', () => {
  test('Escape leaves Settings', () => {
    expect(isSettingsDismissKey({ key: 'Escape', defaultPrevented: false, target: target(false) })).toBe(true);
    expect(isSettingsDismissKey({ key: 'Escape', defaultPrevented: false, target: null })).toBe(true);
  });

  test('other keys do not', () => {
    expect(isSettingsDismissKey({ key: 'Enter', defaultPrevented: false, target: target(false) })).toBe(false);
  });

  test('an Escape that closed a menu or belongs to a text field does not', () => {
    expect(isSettingsDismissKey({ key: 'Escape', defaultPrevented: true, target: target(false) })).toBe(false);
    expect(isSettingsDismissKey({ key: 'Escape', defaultPrevented: false, target: target(true) })).toBe(false);
  });
});

describe('focusReturner', () => {
  const element = (name: string, log: string[], holder: unknown = null) => ({
    isConnected: true,
    focus: () => void log.push(name),
    parentElement: { closest: () => holder },
  });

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

describe('workspaceFocusReturner', () => {
  const inside = (log: string[], holder: unknown = null) => {
    const element = {
      isConnected: true,
      focus: () => void log.push('element'),
      parentElement: { closest: () => holder } as unknown,
    };
    const workspace = { contains: (other: unknown) => other === element };
    return { element, workspace: workspace as unknown as Node };
  };

  test('remembers the parent of a cell editor that closed before Settings opened', () => {
    const log: string[] = [];
    const grid = { isConnected: true, focus: () => void log.push('grid') };
    const { element, workspace } = inside(log, grid);
    const restore = workspaceFocusReturner(workspace, element as unknown as HTMLElement);
    element.isConnected = false;
    element.parentElement = null;
    restore?.();
    expect(log).toEqual(['grid']);
  });

  test('ignores a menu drawn in a portal, whose focus React reports here too', () => {
    const { workspace } = inside([]);
    expect(workspaceFocusReturner(workspace, {} as HTMLElement)).toBeNull();
  });
});
