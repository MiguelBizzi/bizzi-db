import { describe, expect, test } from 'bun:test';
import type { ColumnDefinition } from '../types';
import { activeCellValue, enterAction, isPickedRow, type ActiveCell } from './activeCell';
import { sqlCellCodec } from './cellCodec';
import { documentCellCodec } from './document/documentCellCodec';
import { rowKeyText } from './rowKey';

const id: ColumnDefinition = { name: 'id', type: 'integer', isPrimary: true };
const org: ColumnDefinition = { name: 'org', type: 'integer', isPrimary: true };
const meta: ColumnDefinition = { name: 'meta', type: 'jsonb' };
type Row = Record<string, unknown>;

function valueOf(cell: ActiveCell, rows: Row[], columns: ColumnDefinition[], pending: Record<string, Record<string, unknown>> = {}, loading = false) {
  const pendingByRow = new Map(
    Object.entries(pending).map(([key, cells]) => [
      key,
      Object.fromEntries(Object.entries(cells).map(([name, newValue]) => [name, { newValue }])),
    ]),
  );
  return activeCellValue({ cell, rows, columns, rowKey: rowKeyText, pendingByRow, loading });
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

  test('rows that share part of a composite key stay apart, before and after a reload', () => {
    const load = () => [{ org: 1, id: 1, meta: 'first' }, { org: 1, id: 2, meta: 'second' }];
    const rows = load();
    const cell = { rowPk: { org: 1, id: 2 }, column: 'meta', row: rows[1]! };
    expect(valueOf(cell, rows, [org, id, meta])).toEqual({ value: 'second' });
    expect(valueOf(cell, load(), [org, id, meta])).toEqual({ value: 'second' });
  });

  test('a row hidden by a filter has no value, even when a row sharing part of its key is shown', () => {
    const hidden = { org: 1, id: 2, meta: 'hidden' };
    const cell = { rowPk: { org: 1, id: 2 }, column: 'meta', row: hidden };
    expect(valueOf(cell, [{ org: 1, id: 1, meta: 'shown' }], [org, id, meta])).toBeNull();
  });

  test('a row whose key holds a null is found only while it is the same row', () => {
    const row = { org: 1, id: null, meta: 'x' };
    const cell = { rowPk: { org: 1, id: null }, column: 'meta', row };
    expect(valueOf(cell, [row], [org, id, meta])).toEqual({ value: 'x' });
    expect(valueOf(cell, [{ ...row }], [org, id, meta])).toBeNull();
    const single = { id: null, meta: 'x' };
    expect(valueOf({ rowPk: null, column: 'meta', row: single }, [{ ...single }], [id, meta])).toBeNull();
  });

  test('a reloaded row is found again by its only key column', () => {
    const rows = [{ id: 1, meta: 'first' }, { id: 2, meta: 'reloaded' }];
    expect(valueOf({ rowPk: 2, column: 'meta', row: { id: 2, meta: 'old' } }, rows, [id, meta])).toEqual({ value: 'reloaded' });
  });

  test('a key that two rows show is not a match', () => {
    const rows = [{ id: 1, meta: 'a' }, { id: 1, meta: 'b' }];
    expect(valueOf({ rowPk: 1, column: 'meta', row: { id: 1, meta: 'old' } }, rows, [id, meta])).toBeNull();
  });

  test('nothing has a value while rows load, as those of the old page are still held', () => {
    const rows = [{ id: 1, meta: 'old page' }];
    expect(valueOf({ rowPk: 1, column: 'meta', row: rows[0]! }, rows, [id, meta], {}, true)).toBeNull();
  });

  test('a row without a key takes no staged value', () => {
    const row = { meta: 'stored' };
    expect(valueOf({ rowPk: undefined, column: 'meta', row }, [row], [meta], { undefined: { meta: 'other' } })).toEqual({
      value: 'stored',
    });
  });

  test('a pending value wins, NULL included', () => {
    const rows = [{ id: 1, meta: 'stored' }];
    const cell = { rowPk: 1, column: 'meta', row: rows[0]! };
    expect(valueOf(cell, rows, [id, meta], { 1: { meta: 'staged' } })).toEqual({ value: 'staged' });
    expect(valueOf(cell, rows, [id, meta], { 1: { meta: null } })).toEqual({ value: null });
    expect(valueOf(cell, rows, [id, meta], { 1: { other: 'x' } })).toEqual({ value: 'stored' });
  });
});

describe('enterAction', () => {
  const text: ColumnDefinition = { name: 'notes', type: 'text' };

  test('a JSON cell opens as JSON', () => {
    expect(enterAction({ value: '{"a": 1}' }, meta, sqlCellCodec)).toBe('json');
    expect(enterAction({ value: { a: 1 } }, text, sqlCellCodec)).toBe('json');
    expect(enterAction({ value: { t: 'array', items: [] } }, { name: 'tags', type: 'array' }, documentCellCodec)).toBe('json');
  });

  test('any other cell opens its editor, JSON-looking text included', () => {
    expect(enterAction({ value: '5' }, meta, sqlCellCodec)).toBe('editor');
    expect(enterAction({ value: null }, meta, sqlCellCodec)).toBe('editor');
    expect(enterAction({ value: '{"a": 1}' }, text, sqlCellCodec)).toBe('editor');
    expect(enterAction(null, text, sqlCellCodec)).toBe('editor');
  });

  test('a JSON column whose row is not known opens nothing', () => {
    expect(enterAction(null, meta, sqlCellCodec)).toBe('none');
  });
});

describe('isPickedRow', () => {
  const rowKey = rowKeyText;

  test('of two rows in a table without a key, only the clicked one', () => {
    const rows = [{ meta: 'same' }, { meta: 'same' }];
    const cell: ActiveCell = { rowPk: undefined, column: 'meta', row: rows[1]! };
    expect(rows.map((row) => isPickedRow(cell, row, [meta], rowKey))).toEqual([false, true]);
  });

  test('a composite key is compared whole', () => {
    const cell: ActiveCell = { rowPk: { org: 1, id: 2 }, column: 'meta', row: { org: 1, id: 2 } };
    expect(isPickedRow(cell, { org: 1, id: 2 }, [org, id, meta], rowKey)).toBe(true);
    expect(isPickedRow(cell, { org: 1, id: 1 }, [org, id, meta], rowKey)).toBe(false);
  });

  test('a null key column identifies nothing but the row itself', () => {
    const row = { org: 1, id: null };
    const cell: ActiveCell = { rowPk: { org: 1, id: null }, column: 'meta', row };
    expect(isPickedRow(cell, row, [org, id, meta], rowKey)).toBe(true);
    expect(isPickedRow(cell, { ...row }, [org, id, meta], rowKey)).toBe(false);
  });
});
