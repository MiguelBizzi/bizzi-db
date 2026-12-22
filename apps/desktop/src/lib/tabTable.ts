import type { TableSchema, WorkspaceTab } from '../types';

/**
 * The table a tab shows. Tabs saved by old versions have no `tableId`; those open by name when
 * exactly one table has it. An id that is gone finds nothing, since a table of the same name in
 * another schema is a different table.
 */
export function tabTable(
  tables: TableSchema[],
  tab: Pick<WorkspaceTab, 'tableId' | 'tableName' | 'title'>
): TableSchema | undefined {
  if (tab.tableId) return tables.find((table) => table.id === tab.tableId);
  const name = tab.tableName ?? tab.title;
  const [only, ...others] = tables.filter((table) => table.name === name);
  return others.length === 0 ? only : undefined;
}
