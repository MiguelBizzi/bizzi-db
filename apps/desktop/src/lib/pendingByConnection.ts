import type { PendingModifications } from '../types';
import { hasPending } from './pendingChanges';

/** Keyed by table id, which repeats across databases that have the same schema and table names. */
export type PendingByTable = Record<string, PendingModifications>;

export type PendingByConnection = Record<string, PendingByTable>;

const NOTHING_PENDING: PendingByTable = Object.freeze({});

export function pendingForConnection(
  all: PendingByConnection,
  connectionId: string | undefined,
): PendingByTable {
  return (connectionId && all[connectionId]) || NOTHING_PENDING;
}

export function updateConnectionPending(
  all: PendingByConnection,
  connectionId: string | undefined,
  update: (pending: PendingByTable) => PendingByTable,
): PendingByConnection {
  if (!connectionId) return all;
  const next = update(pendingForConnection(all, connectionId));
  if (Object.keys(next).length === 0) return dropConnectionsPending(all, [connectionId]);
  return { ...all, [connectionId]: next };
}

export function dropConnectionsPending(
  all: PendingByConnection,
  connectionIds: readonly string[],
): PendingByConnection {
  return Object.fromEntries(Object.entries(all).filter(([id]) => !connectionIds.includes(id)));
}

export function hasAnyPending(all: PendingByConnection): boolean {
  return Object.values(all).some((pending) => Object.values(pending).some(hasPending));
}
