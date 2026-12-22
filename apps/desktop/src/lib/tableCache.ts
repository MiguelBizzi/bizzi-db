/** Rows are cached by table id, which two databases with the same schema and table names share. */

export interface TableLoadFailure {
  connectionId: string;
  message: string;
}

type Loaded = { connectionId: string };

export function tablesLoadedFrom(fetches: Record<string, Loaded>, connectionId: string): string[] {
  return Object.keys(fetches).filter((tableId) => fetches[tableId].connectionId === connectionId);
}

export function loadedElsewhere(previous: Loaded | undefined, connectionId: string): boolean {
  return previous?.connectionId !== connectionId;
}

export function withoutTables<V>(byTable: Record<string, V>, tableIds: readonly string[]): Record<string, V> {
  if (!tableIds.some((id) => id in byTable)) return byTable;
  return Object.fromEntries(Object.entries(byTable).filter(([id]) => !tableIds.includes(id)));
}

export function cachedPage<F extends Loaded>(
  fetched: F | undefined,
  connectionId: string,
  hasRows: boolean,
): F | undefined {
  return fetched && fetched.connectionId === connectionId && hasRows ? fetched : undefined;
}

/** Tables whose rows an apply changed when they could not be loaded again, by connection. */
export function createStaleTables() {
  const stale = new Map<string, Set<string>>();
  return {
    mark(connectionId: string, tableIds: readonly string[]) {
      stale.set(connectionId, new Set([...(stale.get(connectionId) ?? []), ...tableIds]));
    },
    take(connectionId: string): string[] {
      const tableIds = [...(stale.get(connectionId) ?? [])];
      stale.delete(connectionId);
      return tableIds;
    },
  };
}

/** A failed refresh keeps the rows it had, and only its toast reports it. */
export function loadFailureToShow({
  failure,
  connectionId,
  hasPage,
  loading,
}: {
  failure: TableLoadFailure | undefined;
  connectionId: string;
  hasPage: boolean;
  loading: boolean;
}): string | undefined {
  if (hasPage || loading || failure?.connectionId !== connectionId) return undefined;
  return failure.message;
}
