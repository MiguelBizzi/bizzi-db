import { describe, expect, test } from 'bun:test';
import type { CollectionKind, CollectionSchema, TableSchema } from '@db/shared';
import { tEn } from '../i18n';
import { shortcutLabel } from '../lib/commands/shortcutLabel';
import {
  collectionMenuItems,
  tableManagementMenuItems,
  type CollectionMenuHandlers,
  type TableManagementHandlers,
} from './tableManagementMenu';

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
  onImport: () => calls.push('import'),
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
    expect(items.map((item) => item.id)).toEqual(['open', 'edit', 'insertDocument', 'newIndex', 'import', 'sep-drop', 'empty', 'drop']);
    expect(disabledIds('collection')).toEqual([]);
    expect(items.find((item) => item.id === 'insertDocument')?.hint).toBe(shortcutLabel('edit.insertRow'));
    expect(items.find((item) => item.id === 'newIndex')?.hint).toBe(shortcutLabel('file.newIndex'));
    expect(items.find((item) => item.id === 'import')?.hint).toBe(shortcutLabel('file.import'));
    for (const item of items) item.onSelect?.();
    expect(calls).toEqual(['open', 'edit', 'insert', 'index', 'import', 'empty', 'drop']);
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
    expect(disabledIds('view')).toEqual(['insertDocument', 'newIndex', 'import', 'empty']);
  });

  test('a time-series collection takes no documents here but does take secondary indexes', () => {
    expect(disabledIds('timeseries')).toEqual(['insertDocument', 'import', 'empty']);
  });

  test('a disabled menu (connection busy) leaves only Open', () => {
    expect(disabledIds('collection', { disabled: true })).toEqual(['insertDocument', 'newIndex', 'import', 'empty', 'drop']);
  });
});

describe('tableManagementMenuItems', () => {
  const table = (extra: Partial<TableSchema> = {}): TableSchema => ({
    id: 'auth.users',
    schema: 'auth',
    name: 'users',
    rowCount: 0,
    sizeMb: 0,
    tags: [],
    columns: [],
    indexes: [],
    createdAt: '',
    updatedAt: '',
    ...extra,
  });
  const run = () => {};
  const all: TableManagementHandlers = {
    onOpen: run,
    onOpenSql: run,
    onEdit: run,
    onNewIndex: run,
    onImport: run,
    onCopySchema: run,
    onEmpty: run,
    onDelete: run,
  };
  const disabled = (target: TableSchema) =>
    tableManagementMenuItems(tEn, target, all)
      .filter((item) => !item.separator && item.disabled)
      .map((item) => item.id);

  const editEntry = (target: TableSchema) =>
    tableManagementMenuItems(tEn, target, all).find((item) => item.id === 'edit');

  test('a managed table keeps only what leaves its structure alone', () => {
    expect(disabled(table({ managed: true }))).toEqual(['newIndex', 'empty', 'delete']);
  });

  test('a managed table or view offers its structure to read', () => {
    expect(editEntry(table({ managed: true }))?.label).toBe('View Structure');
    expect(editEntry(table({ managed: true, isView: true }))?.label).toBe('View Structure');
    expect(editEntry(table())?.label).toBe('Edit Table');
    expect(editEntry(table({ isView: true }))?.label).toBe('Edit View');
  });

  test('an unmanaged table offers everything', () => {
    expect(disabled(table())).toEqual([]);
    expect(disabled(table({ isView: true }))).toEqual(['newIndex', 'import', 'empty']);
  });

  test('import shows its shortcut and is off where rows are read-only', () => {
    const entry = tableManagementMenuItems(tEn, table(), all).find((item) => item.id === 'import');
    expect(entry?.hint).toBe(shortcutLabel('file.import'));
    expect(disabled(table({ managed: true, rowsReadOnly: true }))).toContain('import');
  });
});
