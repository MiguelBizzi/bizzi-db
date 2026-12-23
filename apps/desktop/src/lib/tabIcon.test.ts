import { describe, expect, test } from 'bun:test';
import type { DatabaseSchema, WorkspaceTab } from '../types';
import { tabNamesObject, tabObjectKind } from './tabIcon';

const database = {
  tables: [
    { id: 'public.users', isView: false },
    { id: 'public.active', isView: true },
  ],
  routines: [
    { id: 'r1', kind: 'function' },
    { id: 'r2', kind: 'procedure' },
  ],
} as unknown as Pick<DatabaseSchema, 'tables' | 'routines'>;

const tab = (patch: Partial<WorkspaceTab>) => ({ id: 't', title: '', type: 'table_data', ...patch }) as WorkspaceTab;

describe('tabObjectKind', () => {
  test('table data tabs follow the object', () => {
    expect(tabObjectKind(tab({ tableId: 'public.users' }), database)).toBe('table');
    expect(tabObjectKind(tab({ tableId: 'public.active' }), database)).toBe('view');
    expect(tabObjectKind(tab({ type: 'schema_designer', tableId: 'public.users' }), database)).toBeUndefined();
  });

  test('view and routine designers use their own kind', () => {
    expect(tabObjectKind(tab({ type: 'view_designer' }), database)).toBe('view');
    expect(tabObjectKind(tab({ type: 'function_designer', routineId: 'r1' }), database)).toBe('function');
    expect(tabObjectKind(tab({ type: 'function_designer', routineId: 'r2' }), database)).toBe('procedure');
    expect(tabObjectKind(tab({ type: 'function_designer' }), database)).toBe('function');
  });

  test('other tabs and unknown objects have no object kind', () => {
    expect(tabObjectKind(tab({ type: 'sql_editor' }), database)).toBeUndefined();
    expect(tabObjectKind(tab({ tableId: 'gone' }), database)).toBe('table');
    expect(tabObjectKind(tab({ tableId: 'public.users' }), undefined)).toBe('table');
  });

  test('collection tabs follow the collection kind', () => {
    const db = {
      tables: [],
      collections: [
        { id: 'shop.users', kind: 'collection' },
        { id: 'shop.active', kind: 'view' },
        { id: 'shop.metrics', kind: 'timeseries' },
      ],
    } as unknown as Pick<DatabaseSchema, 'tables' | 'collections'>;
    const coll = (tableId: string) => tab({ type: 'collection_documents', tableId });
    expect(tabObjectKind(coll('shop.users'), db)).toBe('collection');
    expect(tabObjectKind(coll('shop.active'), db)).toBe('view');
    expect(tabObjectKind(coll('shop.metrics'), db)).toBe('timeseries');
    expect(tabObjectKind(coll('shop.gone'), db)).toBe('collection');
    expect(tabObjectKind(coll('shop.users'), undefined)).toBe('collection');
  });
});

describe('tabNamesObject', () => {
  const tab = (patch: Partial<WorkspaceTab>): WorkspaceTab => ({ id: 't', type: 'table_data', title: 'x', ...patch });

  test('is true for a tab that shows a database object', () => {
    expect(tabNamesObject(tab({ tableId: 'a' }))).toBe(true);
    expect(tabNamesObject(tab({ type: 'schema_designer', tableId: 'a' }))).toBe(true);
    expect(tabNamesObject(tab({ type: 'view_designer', tableId: 'a' }))).toBe(true);
    expect(tabNamesObject(tab({ type: 'function_designer', routineId: 'f' }))).toBe(true);
  });

  test('is false for a query, a tool screen and an object not created yet', () => {
    for (const type of ['sql_editor', 'document_query', 'erd_schema', 'metrics', 'platform_overview'] as const) {
      expect(tabNamesObject(tab({ type }))).toBe(false);
    }
    expect(tabNamesObject(tab({ type: 'view_designer' }))).toBe(false);
    expect(tabNamesObject(tab({ type: 'function_designer' }))).toBe(false);
    expect(tabNamesObject(tab({ type: 'sql_editor', tableId: 'a' }))).toBe(false);
  });
});
