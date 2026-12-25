import type { DatabaseSchema } from '../../types';
import { knownRowCount } from '../format';
import type { CommittedChanges } from '../pendingImport';
import type { TablePendingBundle } from '../pendingChanges';

/** By table or collection id. */
export type ImportedCounts = Record<string, { inserted: number; emptied: boolean }>;

/** What the imports of an apply added, for the tables that `emptied` and `applied` say it changed. */
export function importedCounts(
  bundles: TablePendingBundle[],
  { emptied, applied }: Pick<CommittedChanges, 'emptied' | 'applied'>,
): ImportedCounts {
  const counts: ImportedCounts = {};
  for (const { tableId, tableAction, imports } of bundles) {
    if (imports.length === 0) continue;
    const count = {
      inserted: applied.includes(tableId) ? imports.reduce((total, item) => total + item.rowCount, 0) : 0,
      emptied: tableAction === 'truncate' && emptied.includes(tableId),
    };
    if (count.emptied || count.inserted > 0) counts[tableId] = count;
  }
  return counts;
}

/**
 * `schema` with imported rows in its counts. A server can report the old estimate for a long time after
 * an import, so a count equal to the one `before` the apply is corrected; one that differs is newer.
 */
export function withImportedCounts(
  schema: DatabaseSchema,
  before: DatabaseSchema,
  counts: ImportedCounts,
): DatabaseSchema {
  const corrected = (id: string, current: number | null | undefined, previous: number | null | undefined) => {
    const added = counts[id];
    if (!added || current !== previous) return current;
    const known = added.emptied ? 0 : knownRowCount(current ?? NaN);
    return known === null ? current : known + added.inserted;
  };
  return {
    ...schema,
    tables: schema.tables.map((table) => {
      const previous = before.tables.find(({ id }) => id === table.id)?.rowCount;
      const rowCount = corrected(table.id, table.rowCount, previous) ?? table.rowCount;
      return rowCount === table.rowCount ? table : { ...table, rowCount };
    }),
    collections: schema.collections?.map((collection) => {
      const previous = before.collections?.find(({ id }) => id === collection.id)?.documentCount;
      const documentCount = corrected(collection.id, collection.documentCount, previous);
      return documentCount === collection.documentCount ? collection : { ...collection, documentCount };
    }),
  };
}
