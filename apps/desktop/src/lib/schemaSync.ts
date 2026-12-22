import type { DatabaseSchema } from '../types';

export const SCHEMA_CHECK_INTERVAL_MS = 30_000;

export function shouldSkipSchemaIntrospect(
  force: boolean,
  lastFingerprint: string | undefined,
  nextFingerprint: string
): boolean {
  return !force && lastFingerprint === nextFingerprint;
}

export function mergeExplorerTags(
  previous: DatabaseSchema | undefined,
  incoming: DatabaseSchema
): DatabaseSchema {
  if (!previous) return incoming;
  const tagsById = new Map(previous.tables.map((table) => [table.id, table.tags]));
  return {
    ...incoming,
    tables: incoming.tables.map((table) => {
      const tags = tagsById.get(table.id);
      return tags && tags.length > 0 ? { ...table, tags } : table;
    }),
  };
}

export function createSchemaSyncQueue(run: () => Promise<void>): () => Promise<void> {
  let inFlight: Promise<void> | null = null;
  let queued = false;

  const enqueue = (): Promise<void> => {
    if (inFlight) {
      queued = true;
      return inFlight;
    }
    inFlight = (async () => {
      try {
        await run();
      } finally {
        inFlight = null;
        if (queued) {
          queued = false;
          void enqueue();
        }
      }
    })();
    return inFlight;
  };

  return enqueue;
}

/** An answer asked for before a connection moved describes a database it has since left. */
export function createSchemaGuard() {
  const moves = new Map<string, number>();
  return {
    forget(connectionId: string): void {
      moves.set(connectionId, (moves.get(connectionId) ?? 0) + 1);
    },
    async ask<R>(connectionId: string, request: () => Promise<R>): Promise<{ answer: R; stale: boolean }> {
      const before = moves.get(connectionId);
      const answer = await request();
      return { answer, stale: moves.get(connectionId) !== before };
    },
  };
}
