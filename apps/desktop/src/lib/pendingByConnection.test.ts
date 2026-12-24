import { describe, expect, test } from 'bun:test';
import type { ConnectionProfile, TableSchema } from '../types';
import { stageCollectionAction, withoutDroppedCollections } from './document/documentApply';
import {
  applyErrorNotice,
  dropConnectionsPending,
  hasAnyPending,
  interruptedApply,
  pendingForConnection,
  updateConnectionPending,
  type PendingByConnection,
  type PendingByTable,
} from './pendingByConnection';
import { countPendingChanges, emptyPending, flattenPending, rowStatementsForAll, stageTableAction } from './pendingChanges';

const ORDERS = 'public.orders';
const orders = { id: ORDERS, schema: 'public', name: 'orders', columns: [{ name: 'id', type: 'int4', isPrimary: true }] } as unknown as TableSchema;

const stageDrop = (pending: PendingByTable): PendingByTable => ({
  ...pending,
  [ORDERS]: stageTableAction(pending[ORDERS] ?? emptyPending(), 'drop'),
});
const stageDelete = (pending: PendingByTable): PendingByTable => ({
  ...pending,
  [ORDERS]: { ...emptyPending(), deletes: [{ rowId: 7, primaryKeyValue: 7, rowData: { id: 7 } }] },
});
const sqlOn = (all: PendingByConnection, connectionId: string) =>
  rowStatementsForAll(flattenPending(pendingForConnection(all, connectionId), [orders]), 'PostgreSQL');

describe('two connections with the same table id', () => {
  test('a drop staged on one is not counted or applied on the other', () => {
    const all = updateConnectionPending({}, 'staging', stageDrop);
    expect(sqlOn(all, 'production')).toBe('');
    expect(countPendingChanges(pendingForConnection(all, 'production'))).toBe(0);
    expect(sqlOn(all, 'staging')).toContain('DROP TABLE "public"."orders"');
  });

  test('each keeps its own changes to the table', () => {
    let all = updateConnectionPending({}, 'staging', stageDrop);
    all = updateConnectionPending(all, 'production', stageDelete);
    expect(sqlOn(all, 'staging')).toContain('DROP TABLE');
    expect(sqlOn(all, 'staging')).not.toContain('DELETE FROM');
    expect(sqlOn(all, 'production')).toContain('DELETE FROM');
    expect(sqlOn(all, 'production')).not.toContain('DROP TABLE');
  });

  test('clearing one after apply or discard leaves the other staged', () => {
    let all = updateConnectionPending({}, 'staging', stageDrop);
    all = updateConnectionPending(all, 'production', stageDelete);
    all = updateConnectionPending(all, 'staging', () => ({}));
    expect(sqlOn(all, 'staging')).toBe('');
    expect(sqlOn(all, 'production')).toContain('DELETE FROM');
  });

  test('a collection dropped on one keeps the same collection staged on the other', () => {
    const id = 'shop.orders';
    const stage = (pending: PendingByTable) => stageCollectionAction(pending, id, 'drop');
    let all = updateConnectionPending({}, 'staging', stage);
    all = updateConnectionPending(all, 'production', stage);
    all = updateConnectionPending(all, 'staging', (pending) => withoutDroppedCollections(pending, new Set([id])));
    expect(pendingForConnection(all, 'staging')).toEqual({});
    expect(pendingForConnection(all, 'production')[id].tableAction).toBe('drop');
  });
});

test('nothing is staged or shown without an open connection', () => {
  expect(updateConnectionPending({}, undefined, stageDrop)).toEqual({});
  const all = updateConnectionPending({}, 'staging', stageDrop);
  expect(pendingForConnection(all, undefined)).toEqual({});
});

test('connections with nothing staged share one empty value, so effects keyed on it stay quiet', () => {
  expect(pendingForConnection({}, 'staging')).toBe(pendingForConnection({}, 'production'));
});

test('the update warning sees changes parked on any connection', () => {
  const all = updateConnectionPending({}, 'staging', stageDrop);
  expect(hasAnyPending(all)).toBe(true);
  expect(hasAnyPending(updateConnectionPending(all, 'staging', () => ({})))).toBe(false);
  expect(hasAnyPending(updateConnectionPending({}, 'staging', () => ({ [ORDERS]: emptyPending() })))).toBe(false);
});

test('deleting connections drops their changes, and a late apply does not bring them back', () => {
  let all = updateConnectionPending({}, 'a', stageDrop);
  all = updateConnectionPending(all, 'b', stageDrop);
  all = updateConnectionPending(all, 'c', stageDelete);
  all = dropConnectionsPending(all, ['a', 'b']);
  expect(Object.keys(all)).toEqual(['c']);
  expect(updateConnectionPending(all, 'a', () => ({}))).toEqual(all);
});

describe('an apply that ends after its connection changed', () => {
  const profile = { host: 'old.local', port: 5432, database: 'shop', user: 'app' } as ConnectionProfile;
  const hold = (state: { current?: boolean; moved?: boolean }) => ({
    connectionId: 's',
    profile,
    isCurrent: () => state.current ?? false,
    moved: () => state.moved ?? false,
  });

  test('shows its error in the drawer of its own connection only', () => {
    const open = hold({ current: true });
    expect(applyErrorNotice(open, 'Staging', 's', 'denied')).toEqual({ surface: 'drawer', message: 'denied' });
    expect(applyErrorNotice(hold({}), 'Staging', 'p', 'denied')).toEqual({ surface: 'toast', message: 'Staging: denied' });
    expect(applyErrorNotice(hold({}), 'Staging', null, 'denied').surface).toBe('toast');
  });

  test('names the old address once the same connection has moved or is reconnecting', () => {
    const toast = { surface: 'toast' as const, message: 'Staging (old.local:5432/shop): denied' };
    expect(applyErrorNotice(hold({ moved: true }), 'Staging', 's', 'denied')).toEqual(toast);
    expect(applyErrorNotice(hold({}), 'Staging', 's', 'denied')).toEqual(toast);
    expect(applyErrorNotice(hold({ moved: true }), 'Staging', null, 'denied')).toEqual(toast);
  });

  test('says what was applied and what was not sent', () => {
    expect(interruptedApply(hold({}), 'Staging', 's', { applied: 1, unsent: 2 })).toBe(
      'Staging (old.local:5432/shop): Applied: 1. Not sent: 2, because the connection was closed or reconnected in the meantime.',
    );
    expect(interruptedApply(hold({ moved: true }), 'Staging', 's', { applied: 1, unsent: 0 })).toBe(
      'Staging (old.local:5432/shop): Applied: 1, before the connection moved to another database.',
    );
    const closed = 'Staging (old.local:5432/shop): Applied: 1. The connection was closed or reconnected in the meantime.';
    expect(interruptedApply(hold({}), 'Staging', 's', { applied: 1, unsent: 0 })).toBe(closed);
    expect(interruptedApply(hold({ current: true }), 'Staging', null, { applied: 1, unsent: 0 })).toBe(closed);
    expect(interruptedApply(hold({ current: true }), 'Staging', 's', { applied: 1, unsent: 0 })).toBeNull();
    expect(interruptedApply(hold({ moved: true }), 'Staging', 's', { applied: 0, unsent: 0 })).toBeNull();
  });
});
