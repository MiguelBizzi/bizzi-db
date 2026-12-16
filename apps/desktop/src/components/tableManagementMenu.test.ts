import { describe, expect, test } from 'bun:test';
import type { CollectionKind, CollectionSchema } from '@db/shared';
import { tEn } from '../i18n';
import { shortcutLabel } from '../lib/commands/shortcutLabel';
import { collectionMenuItems, type CollectionMenuHandlers } from './tableManagementMenu';

const collection = (kind: CollectionKind): CollectionSchema => ({
  id: 'shop.users',
  database: 'shop',
  name: 'users',
  kind,
  capped: false,
  indexes: [],
});

const handlers = (calls: string[]): CollectionMenuHandlers => ({
  onOpen: () => calls.push('open'),
  onEdit: () => calls.push('edit'),
  onInsertDocument: () => calls.push('insert'),
  onNewIndex: () => calls.push('index'),
  onEmpty: () => calls.push('empty'),
  onDrop: () => calls.push('drop'),
});

const disabledIds = (kind: CollectionKind, opts?: { disabled?: boolean }) =>
  collectionMenuItems(tEn, collection(kind), handlers([]), opts)
    .filter((item) => !item.separator && item.disabled)
    .map((item) => item.id);

describe('collectionMenuItems', () => {
  test('a collection offers every entry with its shortcut', () => {
    const calls: string[] = [];
    const items = collectionMenuItems(tEn, collection('collection'), handlers(calls));
    expect(items.map((item) => item.id)).toEqual(['open', 'edit', 'insertDocument', 'newIndex', 'sep-drop', 'empty', 'drop']);
    expect(disabledIds('collection')).toEqual([]);
    expect(items.find((item) => item.id === 'insertDocument')?.hint).toBe(shortcutLabel('edit.insertRow'));
    expect(items.find((item) => item.id === 'newIndex')?.hint).toBe(shortcutLabel('file.newIndex'));
    for (const item of items) item.onSelect?.();
    expect(calls).toEqual(['open', 'edit', 'insert', 'index', 'empty', 'drop']);
  });

  test('edit collection item opens structure', () => {
    const calls: string[] = [];
    const edit = collectionMenuItems(tEn, collection('view'), handlers(calls)).find((item) => item.id === 'edit');
    expect(edit?.label).toBe('Edit Collection');
    expect(edit?.disabled).toBeFalsy();
    edit?.onSelect?.();
    expect(calls).toEqual(['edit']);
  });

  test('Empty and Drop stage their change; the labels say a form follows', () => {
    const items = collectionMenuItems(tEn, collection('collection'), handlers([]));
    expect(items.find((item) => item.id === 'empty')?.label).toBe('Empty Collection…');
    expect(items.find((item) => item.id === 'drop')?.label).toBe('Drop Collection…');
  });

  test('a view takes no documents and no indexes', () => {
    expect(disabledIds('view')).toEqual(['insertDocument', 'newIndex', 'empty']);
  });

  test('a time-series collection takes no documents here but does take secondary indexes', () => {
    expect(disabledIds('timeseries')).toEqual(['insertDocument', 'empty']);
  });

  test('a disabled menu (connection busy) leaves only Open', () => {
    expect(disabledIds('collection', { disabled: true })).toEqual(['insertDocument', 'newIndex', 'empty', 'drop']);
  });
});
