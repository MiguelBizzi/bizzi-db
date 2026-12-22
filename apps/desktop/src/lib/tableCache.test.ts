import { describe, expect, test } from 'bun:test';
import { cachedPage, createStaleTables, loadFailureToShow, loadedElsewhere, tablesLoadedFrom, withoutTables } from './tableCache';

const fetches = {
  'public.users': { connectionId: 'c1', limit: 100 },
  'public.orders': { connectionId: 'c2', limit: 100 },
};

describe('tablesLoadedFrom', () => {
  test('lists the tables last loaded through the connection', () => {
    expect(tablesLoadedFrom(fetches, 'c1')).toEqual(['public.users']);
    expect(tablesLoadedFrom(fetches, 'c3')).toEqual([]);
  });
});

describe('loadedElsewhere', () => {
  test('is true unless the last load of the table used this connection', () => {
    expect(loadedElsewhere(fetches['public.users'], 'c2')).toBe(true);
    expect(loadedElsewhere(undefined, 'c1')).toBe(true);
    expect(loadedElsewhere(fetches['public.users'], 'c1')).toBe(false);
  });
});

describe('withoutTables', () => {
  const rows = { 'public.users': [1], 'public.orders': [2] };

  test('removes the entries of those tables only', () => {
    expect(withoutTables(rows, ['public.users', 'public.none'])).toEqual({ 'public.orders': [2] });
    expect(rows).toHaveProperty(['public.users']);
  });

  test('keeps the same object when there is nothing to remove', () => {
    expect(withoutTables(rows, ['public.none'])).toBe(rows);
  });
});

describe('cachedPage', () => {
  const fetched = fetches['public.users'];

  test('is the last load, once its rows are here', () => {
    expect(cachedPage(fetched, 'c1', true)).toBe(fetched);
  });

  test('is nothing while the rows are missing or belong to another connection', () => {
    expect(cachedPage(fetched, 'c1', false)).toBeUndefined();
    expect(cachedPage(fetched, 'c2', true)).toBeUndefined();
    expect(cachedPage(undefined, 'c1', true)).toBeUndefined();
  });
});

describe('loadFailureToShow', () => {
  const failure = { connectionId: 'c1', message: 'permission denied' };
  const view = { failure, connectionId: 'c1', hasPage: false, loading: false };

  test('is the message of a load that left the table with no rows', () => {
    expect(loadFailureToShow(view)).toBe('permission denied');
  });

  test('is nothing when a refresh failed over rows already shown', () => {
    expect(loadFailureToShow({ ...view, hasPage: true })).toBeUndefined();
  });

  test('is nothing while loading, after success or for another connection', () => {
    expect(loadFailureToShow({ ...view, loading: true })).toBeUndefined();
    expect(loadFailureToShow({ ...view, failure: undefined })).toBeUndefined();
    expect(loadFailureToShow({ ...view, connectionId: 'c2' })).toBeUndefined();
  });
});

describe('createStaleTables', () => {
  test('returns the tables of one connection once', () => {
    const stale = createStaleTables();
    stale.mark('c1', ['public.users', 'public.orders']);
    stale.mark('c1', ['public.users']);
    stale.mark('c2', ['public.users']);
    expect(stale.take('c1')).toEqual(['public.users', 'public.orders']);
    expect(stale.take('c1')).toEqual([]);
    expect(stale.take('c2')).toEqual(['public.users']);
  });
});
