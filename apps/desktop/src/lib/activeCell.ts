import type { ColumnDefinition } from '../types';

type Row = Record<string, unknown>;

export interface ActiveCell {
  rowPk: unknown;
  column: string;
  /** The row the cell was picked in; `rowPk` alone cannot tell rows apart without a key or with a composite one. */
  row: Row;
}

function activeRow({ rowPk, row }: ActiveCell, rows: Row[], columns: ColumnDefinition[], rowKey: (value: unknown) => string) {
  if (rows.includes(row)) return row;
  // Loading the page again makes new row objects, which only a key of one column finds for certain.
  const keys = columns.filter((column) => column.isPrimary);
  if (keys.length !== 1) return undefined;
  const key = rowKey(rowPk);
  const matches = rows.filter((candidate) => rowKey(candidate[keys[0].name]) === key);
  return matches.length === 1 ? matches[0] : undefined;
}

/** What the active cell shows, staged edit included; `null` when its row is not among `rows`. */
export function activeCellValue(opts: {
  cell: ActiveCell;
  /** The rows on screen. */
  rows: Row[];
  columns: ColumnDefinition[];
  rowKey: (value: unknown) => string;
  pendingByRow: ReadonlyMap<string, Record<string, { newValue: unknown }>>;
}): { value: unknown } | null {
  const { cell, rows, columns, rowKey, pendingByRow } = opts;
  const row = activeRow(cell, rows, columns, rowKey);
  if (!row) return null;
  const pending = pendingByRow.get(rowKey(cell.rowPk))?.[cell.column];
  return { value: pending ? pending.newValue : row[cell.column] };
}
