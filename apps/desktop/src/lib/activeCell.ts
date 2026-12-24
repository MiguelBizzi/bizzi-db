import type { ColumnDefinition } from '../types';
import { isJsonColumn, type CellCodec } from './cellCodec';
import { primaryKeyColumns, rowKeyEntries, rowKeyOf } from './rowKey';

type Row = Record<string, unknown>;

export interface ActiveCell {
  /** From `rowKeyOf`. */
  rowPk: unknown;
  column: string;
  /** The row the cell was picked in, which is all that tells rows apart in a table without a key. */
  row: Row;
}

type KeyText = (key: unknown) => string;

/** `null` when the key does not identify a row: the table has none, or part of it is missing or null. */
function identityOf(key: unknown, columns: ColumnDefinition[], rowKey: KeyText): string | null {
  return rowKeyEntries({ columns }, key) ? rowKey(key) : null;
}

/** Whether `row` is the one the cell was picked in, or that row loaded again. */
export function isPickedRow(cell: ActiveCell, row: Row, columns: ColumnDefinition[], rowKey: KeyText): boolean {
  if (row === cell.row) return true;
  const picked = identityOf(cell.rowPk, columns, rowKey);
  if (picked === null) return false;
  return picked === identityOf(rowKeyOf(primaryKeyColumns({ columns }), row), columns, rowKey);
}

function activeRow(cell: ActiveCell, rows: Row[], columns: ColumnDefinition[], rowKey: KeyText): Row | undefined {
  if (rows.includes(cell.row)) return cell.row;
  const matches = rows.filter((row) => isPickedRow(cell, row, columns, rowKey));
  return matches.length === 1 ? matches[0] : undefined;
}

/** What the active cell shows, staged edit included; `null` when its row is not among `rows` or rows are loading. */
export function activeCellValue(opts: {
  cell: ActiveCell;
  /** The rows on screen. */
  rows: Row[];
  columns: ColumnDefinition[];
  rowKey: KeyText;
  pendingByRow: ReadonlyMap<string, Record<string, { newValue: unknown }>>;
  /** `rows` still holds the previous page. */
  loading: boolean;
}): { value: unknown } | null {
  const { cell, rows, columns, rowKey, pendingByRow, loading } = opts;
  if (loading) return null;
  const row = activeRow(cell, rows, columns, rowKey);
  if (!row) return null;
  const key = identityOf(cell.rowPk, columns, rowKey);
  const pending = key === null ? undefined : pendingByRow.get(key)?.[cell.column];
  return { value: pending ? pending.newValue : row[cell.column] };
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
