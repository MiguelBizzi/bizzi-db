import type { ColumnDefinition } from '../types';
import { isJsonColumn, type CellCodec } from './cellCodec';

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

/** What the active cell shows, staged edit included; `null` when its row is not among `rows` or rows are loading. */
export function activeCellValue(opts: {
  cell: ActiveCell;
  /** The rows on screen. */
  rows: Row[];
  columns: ColumnDefinition[];
  rowKey: (value: unknown) => string;
  pendingByRow: ReadonlyMap<string, Record<string, { newValue: unknown }>>;
  /** `rows` still holds the previous page. */
  loading: boolean;
}): { value: unknown } | null {
  const { cell, rows, columns, rowKey, pendingByRow, loading } = opts;
  if (loading) return null;
  const row = activeRow(cell, rows, columns, rowKey);
  if (!row) return null;
  const pending = pendingByRow.get(rowKey(cell.rowPk))?.[cell.column];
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

/** `next` found its row by key, which rows can share, so the same cell keeps the row it was picked in. */
export function keepPickedRow(prev: ActiveCell | null, next: ActiveCell, rowKey: (value: unknown) => string): ActiveCell {
  return prev && prev.column === next.column && rowKey(prev.rowPk) === rowKey(next.rowPk) ? prev : next;
}
