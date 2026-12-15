import type { Paradigm } from '@db/shared';
import type { FilterClause, SortClause } from '../types';

// Grid view state is keyed by column name, so a schema change (drop, rename) leaves
// entries that point at nothing. Each helper returns its input unchanged when nothing
// is stale, so a setState with the result does not re-render.

// A collection's columns are a sample of its documents, plus any expanded fields: a field
// missing from the sample, or a filter on a nested path, is still valid.
export function columnsDefineView(paradigm: Paradigm | undefined): boolean {
  return paradigm !== 'document';
}

export function pruneHiddenColumns(hidden: string[], columnNames: string[]): string[] {
  const known = new Set(columnNames);
  const kept = hidden.filter((name) => known.has(name));
  return kept.length === hidden.length ? hidden : kept;
}

export function pruneSortToColumns(sort: SortClause | null, columnNames: string[]): SortClause | null {
  return sort && !columnNames.includes(sort.column) ? null : sort;
}

export function pruneFiltersToColumns(filters: FilterClause[], columnNames: string[]): FilterClause[] {
  const known = new Set(columnNames);
  const kept = filters.filter((filter) => known.has(filter.column));
  return kept.length === filters.length ? filters : kept;
}

export function pruneCellToColumns<T extends { column: string }>(
  cell: T | null,
  columnNames: string[]
): T | null {
  return cell && !columnNames.includes(cell.column) ? null : cell;
}
