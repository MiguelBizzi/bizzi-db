import { describe, expect, test } from 'bun:test';
import type { WorkspaceTab } from '../types';
import { createTabFormStore, savedObjectTabIds } from './tabFormState';

describe('tab form store', () => {
  test('keeps a value per tab and field until the tab closes', () => {
    const store = createTabFormStore();
    expect(store.read('t1', 'draft')).toBeUndefined();
    store.write('t1', 'draft', { name: 'orders_v' });
    store.write('t1', 'schema', 'shop');
    store.write('t2', 'draft', { name: 'other' });
    expect(store.read('t1', 'draft')).toEqual({ name: 'orders_v' });
    expect(store.has('t1', 'schema')).toBe(true);

    store.prune(['t2']);
    expect(store.has('t1', 'draft')).toBe(false);
    expect(store.has('t1', 'schema')).toBe(false);
    expect(store.read('t2', 'draft')).toEqual({ name: 'other' });
  });

  test('tab ids containing the separator do not collide', () => {
    const store = createTabFormStore();
    store.write('a:b', 'c', 1);
    store.write('a', 'b:c', 2);
    expect(store.read('a:b', 'c')).toBe(1);
    expect(store.read('a', 'b:c')).toBe(2);
    store.prune(['a']);
    expect(store.has('a:b', 'c')).toBe(false);
    expect(store.read('a', 'b:c')).toBe(2);
  });

  test('forgets the tabs it is given, and reads nothing back for them', () => {
    const store = createTabFormStore();
    store.write('t1', 'draft', { body: 'old' });
    store.write('t1', 'baseline', 'old');
    store.write('t2', 'draft', { body: 'kept' });

    store.forget(['t1', 'unknown']);

    expect(store.has('t1', 'draft')).toBe(false);
    expect(store.has('t1', 'baseline')).toBe(false);
    expect(store.read('t2', 'draft')).toEqual({ body: 'kept' });
  });
});

describe('savedObjectTabIds', () => {
  const tab = (id: string, extra: Partial<WorkspaceTab>) => ({ id, ...extra }) as WorkspaceTab;

  test('lists the tabs of a connection that edit an object it already has', () => {
    const tabs = [
      tab('routine', { databaseId: 'c1', routineId: 'public.f(integer)' }),
      tab('view', { databaseId: 'c1', tableId: 'public.v' }),
      tab('untagged', { routineId: 'public.g()' }),
      tab('new routine', { databaseId: 'c1' }),
      tab('other connection', { databaseId: 'c2', routineId: 'public.f(integer)' }),
    ];
    expect(savedObjectTabIds(tabs, 'c1')).toEqual(['routine', 'view', 'untagged']);
  });
});
