import type { ColumnDefinition, TableSchema } from '../../types';
import { hasDefault, isNullable } from '../insertRow';

/** Per file column: the table column it fills, or null to leave it out. */
export type ColumnMapping = (string | null)[];

const looseName = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[\p{M}\s_-]/gu, '')
    .toLowerCase();

export function mappableColumns(table: TableSchema): ColumnDefinition[] {
  return table.columns.filter(
    (column) => column.generated == null && column.type.trim().toLowerCase() !== 'rowversion'
  );
}

export function autoMap(fileColumns: string[], table: TableSchema): ColumnMapping {
  const unclaimed = new Set(mappableColumns(table).map((column) => column.name));
  const claim = (name: string | undefined) => {
    if (name === undefined || !unclaimed.delete(name)) return null;
    return name;
  };
  // Every exact name is claimed before a loose one can take it.
  const exact = fileColumns.map(claim);
  return fileColumns.map((fileColumn, i) => {
    if (exact[i] !== null) return exact[i];
    const loose = looseName(fileColumn);
    return loose ? claim([...unclaimed].find((name) => looseName(name) === loose)) : null;
  });
}

export type MappingIssue = { kind: 'nothingMapped' } | { kind: 'duplicate'; column: string };

export function mappingIssues(mapping: ColumnMapping): MappingIssue[] {
  const mapped = mapping.filter((column): column is string => column !== null);
  if (mapped.length === 0) return [{ kind: 'nothingMapped' }];
  const duplicates = new Set(mapped.filter((column, i) => mapped.indexOf(column) !== i));
  return [...duplicates].map((column) => ({ kind: 'duplicate', column }));
}

/** NOT NULL columns with no default that nothing fills; a warning, since PostgreSQL identity columns look the same. */
export function unfilledRequired(mapping: ColumnMapping, table: TableSchema): string[] {
  return mappableColumns(table)
    .filter(
      (column) =>
        !isNullable(column) &&
        !hasDefault(column) &&
        column.identity == null &&
        !mapping.includes(column.name)
    )
    .map((column) => column.name);
}
