import { describe, expect, test } from 'bun:test';
import { escapeSteps, isSettingsDismissKey, workspaceFocusReturner } from './dismiss';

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

test('an Escape in a color field may close its picker, so it does not leave Settings', () => {
  const field = { closest: (selector: string) => (selector === 'input[type=color]' ? {} : null) };
  const event = { key: 'Escape', defaultPrevented: false, target: field as unknown as EventTarget };
  expect(isSettingsDismissKey(event)).toBe(false);
});

describe('escapeSteps', () => {
  test('the newest step takes Escape, and hands it back when it goes', () => {
    const steps = escapeSteps();
    const log: string[] = [];
    expect(steps.run()).toBe(false);
    const leaveEditor = steps.push(() => log.push('editor'));
    const leaveDialog = steps.push(() => log.push('dialog'));
    expect(steps.run()).toBe(true);
    leaveDialog();
    steps.run();
    leaveEditor();
    expect(steps.run()).toBe(false);
    expect(log).toEqual(['dialog', 'editor']);
  });

  test('a step under another can go first', () => {
    const steps = escapeSteps();
    const log: string[] = [];
    const leaveEditor = steps.push(() => log.push('editor'));
    steps.push(() => log.push('dialog'));
    leaveEditor();
    steps.run();
    expect(log).toEqual(['dialog']);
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
