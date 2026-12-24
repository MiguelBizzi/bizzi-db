import { describe, expect, test } from 'bun:test';
import type { ColumnDefinition } from '../types';
import { activeCellValue, type ActiveCell } from './activeCell';
import { sqlCellCodec } from './cellCodec';

const id: ColumnDefinition = { name: 'id', type: 'integer', isPrimary: true };
const org: ColumnDefinition = { name: 'org', type: 'integer', isPrimary: true };
const meta: ColumnDefinition = { name: 'meta', type: 'jsonb' };
type Row = Record<string, unknown>;

function valueOf(cell: ActiveCell, rows: Row[], columns: ColumnDefinition[], pending: Record<string, Record<string, unknown>> = {}) {
  const pendingByRow = new Map(
    Object.entries(pending).map(([key, cells]) => [
      key,
      Object.fromEntries(Object.entries(cells).map(([name, newValue]) => [name, { newValue }])),
    ]),
  );
  return activeCellValue({ cell, rows, columns, rowKey: sqlCellCodec.rowKey!, pendingByRow });
}

describe('activeCellValue', () => {
  test('without a key column it reads the row that was clicked', () => {
    const rows = [{ meta: 'first' }, { meta: 'second' }];
    expect(valueOf({ rowPk: undefined, column: 'meta', row: rows[1] }, rows, [meta])).toEqual({ value: 'second' });
  });

  test('without a key column a row that is gone is not replaced by another', () => {
    const clicked = { meta: 'old' };
    expect(valueOf({ rowPk: undefined, column: 'meta', row: clicked }, [{ meta: 'other' }], [meta])).toBeNull();
  });

  test('rows that share the first key column stay apart', () => {
    const rows = [{ org: 1, id: 1, meta: 'first' }, { org: 1, id: 2, meta: 'second' }];
    expect(valueOf({ rowPk: 1, column: 'meta', row: rows[1] }, rows, [org, id, meta])).toEqual({ value: 'second' });
  });

  test('a row hidden by a filter has no value, even when a row sharing its key is shown', () => {
    const shown = { org: 1, id: 1, meta: 'shown' };
    const hidden = { org: 1, id: 2, meta: 'hidden' };
    expect(valueOf({ rowPk: 1, column: 'meta', row: hidden }, [shown], [org, id, meta])).toBeNull();
    expect(valueOf({ rowPk: 2, column: 'meta', row: { id: 2, meta: 'x' } }, [{ id: 1, meta: 'y' }], [id, meta])).toBeNull();
  });

  test('a reloaded row is found again by its only key column', () => {
    const rows = [{ id: 1, meta: 'first' }, { id: 2, meta: 'reloaded' }];
    expect(valueOf({ rowPk: 2, column: 'meta', row: { id: 2, meta: 'old' } }, rows, [id, meta])).toEqual({ value: 'reloaded' });
  });

  test('a key that two rows show is not a match', () => {
    const rows = [{ id: 1, meta: 'a' }, { id: 1, meta: 'b' }];
    expect(valueOf({ rowPk: 1, column: 'meta', row: { id: 1, meta: 'old' } }, rows, [id, meta])).toBeNull();
  });

  test('a pending value wins, NULL included', () => {
    const rows = [{ id: 1, meta: 'stored' }];
    const cell = { rowPk: 1, column: 'meta', row: rows[0]! };
    expect(valueOf(cell, rows, [id, meta], { 1: { meta: 'staged' } })).toEqual({ value: 'staged' });
    expect(valueOf(cell, rows, [id, meta], { 1: { meta: null } })).toEqual({ value: null });
    expect(valueOf(cell, rows, [id, meta], { 1: { other: 'x' } })).toEqual({ value: 'stored' });
  });
});
