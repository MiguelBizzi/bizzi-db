import type { ColumnDefinition } from '../types';
import { isJsonColumn, type CellCodec } from './cellCodec';
import { keyStillIdentifies, primaryKeyColumns, rowKeyEntries, rowKeyOf } from './rowKey';

type Row = Record<string, unknown>;

export interface ActiveCell {
  column: string;
  /** The row the cell was picked in, which is all that tells rows apart in a table without a key. */
  row: Row;
  /** The key columns when it was picked; a schema refresh can change them while the cell stays active. */
  keyColumns: readonly string[];
}

type KeyText = (key: unknown) => string;

/** `null` when the key does not identify a row: the table has none, or part of it is missing or null. */
function identityOf(key: unknown, columns: ColumnDefinition[], rowKey: KeyText): string | null {
  return rowKeyEntries({ columns }, key) ? rowKey(key) : null;
}

/** Whether `row` is the one the cell was picked in, or that row loaded again. */
export function isPickedRow(cell: ActiveCell, row: Row, columns: ColumnDefinition[], rowKey: KeyText): boolean {
  if (row === cell.row) return true;
  const picked = rowKeyOf(cell.keyColumns, cell.row);
  if (!keyStillIdentifies({ columns }, cell.keyColumns, picked)) return false;
  return rowKey(picked) === identityOf(rowKeyOf(cell.keyColumns, row), columns, rowKey);
}

/** The active cell's row among `rows`, with its key under the current key columns; `null` when it is not there. */
export function findActiveRow(
  cell: ActiveCell,
  rows: Row[],
  columns: ColumnDefinition[],
  rowKey: KeyText,
): { row: Row; rowPk: unknown } | null {
  const matches = rows.includes(cell.row)
    ? [cell.row]
    : rows.filter((row) => isPickedRow(cell, row, columns, rowKey));
  if (matches.length !== 1) return null;
  return { row: matches[0], rowPk: rowKeyOf(primaryKeyColumns({ columns }), matches[0]) };
}

/** What the active cell shows, staged edit included; `null` when its row is not on screen or rows are loading. */
export function activeCellValue(opts: {
  /** From `findActiveRow`. */
  active: { row: Row; rowPk: unknown } | null;
  column: string;
  columns: ColumnDefinition[];
  rowKey: KeyText;
  pendingByRow: ReadonlyMap<string, Record<string, { newValue: unknown }>>;
  /** The rows searched may still be the previous page. */
  loading: boolean;
}): { value: unknown } | null {
  const { active, column, columns, rowKey, pendingByRow, loading } = opts;
  if (loading || !active) return null;
  const key = identityOf(active.rowPk, columns, rowKey);
  const pending = key === null ? undefined : pendingByRow.get(key)?.[column];
  return { value: pending ? pending.newValue : active.row[column] };
}

/** What Enter opens on the active cell; `shown` comes from `activeCellValue`. */
export function enterAction(
  shown: { value: unknown } | null,
  column: ColumnDefinition,
  codec: Pick<CellCodec, 'isJson'>,
): 'json' | 'editor' | 'none' {
  if (!shown) return isJsonColumn(column) ? 'none' : 'editor';
  return codec.isJson(shown.value, column) ? 'json' : 'editor';
}
