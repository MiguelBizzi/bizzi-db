import type { PendingModifications } from '../types';
import { tEn, type T } from '../i18n';
import type { SessionHold } from './connectionSessions';
import { targetLabel } from './connectionTarget';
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

/**
 * An apply can end after the user has left its connection, or after that connection has moved to
 * another database; the drawer then shows other changes than the ones applied.
 */
export function applyErrorNotice(
  hold: Pick<SessionHold, 'connectionId' | 'profile' | 'isCurrent' | 'moved'>,
  name: string,
  openConnectionId: string | null,
  message: string,
): { surface: 'drawer' | 'toast'; message: string } {
  const isOpen = hold.connectionId === openConnectionId;
  if (isOpen && hold.isCurrent()) return { surface: 'drawer', message };
  // The name alone would point at the database the connection reaches now.
  const source = hold.profile && (isOpen || hold.moved()) ? `${name} (${targetLabel(hold.profile)})` : name;
  return { surface: 'toast', message: `${source}: ${message}` };
}

export interface ApplyCounts {
  applied: number;
  /** Held back because the connection changed, not because a change before them failed. */
  unsent: number;
}

/**
 * What to tell the user, always as a toast because the drawer may be closed by now, when the
 * connection changed under an apply; null when all went as asked.
 */
export function interruptedApply(
  hold: Pick<SessionHold, 'connectionId' | 'profile' | 'isCurrent' | 'moved'>,
  name: string,
  openConnectionId: string | null,
  counts: ApplyCounts,
  t: T = tEn,
): string | null {
  const applied = String(counts.applied);
  const source = hold.profile ? `${name} (${targetLabel(hold.profile)})` : name;
  if (counts.unsent > 0) return `${source}: ${t('app.pending.stopped', { applied, unsent: String(counts.unsent) })}`;
  if (counts.applied === 0) return null;
  // The message about discarded changes counts the ones that were still on their way.
  if (hold.moved()) return `${source}: ${t('app.pending.appliedBeforeMove', { applied })}`;
  // A reconnect under way may still end on another database, so this only says what is known.
  if (hold.connectionId !== openConnectionId || !hold.isCurrent())
    return `${source}: ${t('app.pending.appliedBeforeClose', { applied })}`;
  return null;
}
