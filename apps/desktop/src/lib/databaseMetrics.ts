import type { DatabaseSchema, TableSchema } from '../types';

export interface DatabaseMetricsSummary {
  /** `null`: the server did not report it. */
  activeConnections: number | null;
  /** `null`: the server did not report it. */
  totalSizeMb: number | null;
  objectCount: number;
}

type MeasuredSchema = Pick<DatabaseSchema, 'activeConnections' | 'totalSizeMb'> & {
  tables: Pick<TableSchema, 'isView'>[];
};

// Introspection sends 0 when a catalog query fails, for example for lack of permission. The app's own
// connection always counts, and a table takes space on every engine, so those zeros are failed reads.
export function databaseMetrics({ activeConnections, totalSizeMb, tables }: MeasuredSchema): DatabaseMetricsSummary {
  const holdsTables = tables.some((table) => !table.isView);
  return {
    activeConnections: activeConnections > 0 ? activeConnections : null,
    totalSizeMb: totalSizeMb > 0 || !holdsTables ? totalSizeMb : null,
    objectCount: tables.length,
  };
}
