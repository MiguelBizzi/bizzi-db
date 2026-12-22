import { describe, expect, test } from 'bun:test';
import { shortcutLabel } from '../lib/commands/shortcutLabel';
import { tEn } from '../i18n';
import { createMenuItems } from './createMenu';

describe('createMenuItems', () => {
  test('offers table, view and function with their File menu shortcuts', () => {
    const calls: string[] = [];
    const items = createMenuItems(tEn, {
      onNewTable: () => calls.push('table'),
      onNewView: () => calls.push('view'),
      onNewFunction: () => calls.push('function'),
    });
    expect(items.map((item) => item.id)).toEqual(['new-table', 'new-view', 'new-function']);
    expect(items.map((item) => item.hint)).toEqual([
      shortcutLabel('file.newTable'),
      shortcutLabel('file.newView'),
      shortcutLabel('file.newFunction'),
    ]);
    expect(items.every((item) => item.hint)).toBe(true);
    for (const item of items) item.onSelect?.();
    expect(calls).toEqual(['table', 'view', 'function']);
  });

  test('offers a storage bucket only where there is storage', () => {
    let opened = false;
    const items = createMenuItems(tEn, { onNewBucket: () => (opened = true) });
    const bucket = items.find((item) => item.id === 'new-bucket');
    expect(bucket?.hint).toBe(shortcutLabel('file.newBucket'));
    bucket?.onSelect?.();
    expect(opened).toBe(true);
  });

  test('disables entries without a handler', () => {
    expect(createMenuItems(tEn, {}).every((item) => item.disabled)).toBe(true);
  });
});
