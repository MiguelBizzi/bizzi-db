import type { TableSchema } from '../types';

type Keyed = Pick<TableSchema, 'columns'>;

/** Empty when the table has no primary key: its rows cannot be told apart, so none may be edited or deleted. */
export function primaryKeyColumns(table?: Keyed): string[] {
  return table?.columns.filter((column) => column.isPrimary).map((column) => column.name) ?? [];
}

/**
 * What identifies a row in selection and staged changes: the bare value of a one-column key, or
 * `{ column: value }` for a composite one. `undefined` when the row does not hold the whole key.
 */
export function rowKeyOf(keyColumns: readonly string[], row: Record<string, unknown>): unknown {
  if (keyColumns.length === 0 || keyColumns.some((name) => row[name] === undefined)) return undefined;
  if (keyColumns.length === 1) return row[keyColumns[0]];
  return Object.fromEntries(keyColumns.map((name) => [name, row[name]]));
}

/** A key as a string to compare and index by; `String()` would make every composite key "[object Object]". */
export function rowKeyText(key: unknown): string {
  return typeof key === 'object' && key !== null ? JSON.stringify(key) : String(key);
}

/** The key as column and value pairs, or `null` when it does not identify one row of `table`. */
export function rowKeyEntries(table: Keyed | undefined, key: unknown): [string, unknown][] | null {
  const columns = primaryKeyColumns(table);
  if (columns.length === 0 || key === null || key === undefined) return null;
  if (columns.length === 1) return [[columns[0], key]];
  if (typeof key !== 'object') return null;
  const values = key as Record<string, unknown>;
  if (columns.some((name) => values[name] === null || values[name] === undefined)) return null;
  return columns.map((name) => [name, values[name]]);
}

/**
 * Whether `key`, read from a row while the key columns were `readWith`, still names one row of
 * `table`. The same value under other key columns would name another row.
 */
export function keyStillIdentifies(table: Keyed, readWith: readonly string[], key: unknown): boolean {
  const columns = primaryKeyColumns(table);
  const sameColumns = columns.length === readWith.length && columns.every((name, i) => name === readWith[i]);
  return sameColumns && rowKeyEntries(table, key) !== null;
}

export function rowKeyLabel(
  table: Keyed | undefined,
  key: unknown,
  formatValue: (value: unknown) => string,
): string {
  const entries = rowKeyEntries(table, key);
  if (!entries) return formatValue(key);
  return entries.map(([name, value]) => `${name} = ${formatValue(value)}`).join(', ');
}
