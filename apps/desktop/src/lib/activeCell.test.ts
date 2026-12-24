import { describe, expect, test } from 'bun:test';
import type { ColumnDefinition } from '../types';
import { activeCellValue, enterAction, findActiveRow, isPickedRow, type ActiveCell } from './activeCell';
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
  const active = findActiveRow(cell, rows, columns, rowKeyText);
  return activeCellValue({ active, column: cell.column, columns, rowKey: rowKeyText, pendingByRow, loading });
}

describe('activeCellValue', () => {
  test('without a key column it reads the row that was clicked', () => {
    const rows = [{ meta: 'first' }, { meta: 'second' }];
    expect(valueOf({ column: 'meta', row: rows[1], keyColumns: [] }, rows, [meta])).toEqual({ value: 'second' });
  });

  test('without a key column a row that is gone is not replaced by another', () => {
    const clicked = { meta: 'old' };
    expect(valueOf({ column: 'meta', row: clicked, keyColumns: [] }, [{ meta: 'other' }], [meta])).toBeNull();
  });

  test('rows that share part of a composite key stay apart, before and after a reload', () => {
    const load = () => [{ org: 1, id: 1, meta: 'first' }, { org: 1, id: 2, meta: 'second' }];
    const rows = load();
    const cell = { column: 'meta', row: rows[1]!, keyColumns: ['org', 'id'] };
    expect(valueOf(cell, rows, [org, id, meta])).toEqual({ value: 'second' });
    expect(valueOf(cell, load(), [org, id, meta])).toEqual({ value: 'second' });
  });

  test('a row hidden by a filter has no value, even when a row sharing part of its key is shown', () => {
    const hidden = { org: 1, id: 2, meta: 'hidden' };
    const cell = { column: 'meta', row: hidden, keyColumns: ['org', 'id'] };
    expect(valueOf(cell, [{ org: 1, id: 1, meta: 'shown' }], [org, id, meta])).toBeNull();
  });

  test('a row whose key holds a null is found only while it is the same row', () => {
    const row = { org: 1, id: null, meta: 'x' };
    const cell = { column: 'meta', row, keyColumns: ['org', 'id'] };
    expect(valueOf(cell, [row], [org, id, meta])).toEqual({ value: 'x' });
    expect(valueOf(cell, [{ ...row }], [org, id, meta])).toBeNull();
    const single = { id: null, meta: 'x' };
    expect(valueOf({ column: 'meta', row: single, keyColumns: ['id'] }, [{ ...single }], [id, meta])).toBeNull();
  });

  test('a reloaded row is found again by its only key column', () => {
    const rows = [{ id: 1, meta: 'first' }, { id: 2, meta: 'reloaded' }];
    expect(valueOf({ column: 'meta', row: { id: 2, meta: 'old' }, keyColumns: ['id'] }, rows, [id, meta])).toEqual({ value: 'reloaded' });
  });

  test('a key that two rows show is not a match', () => {
    const rows = [{ id: 1, meta: 'a' }, { id: 1, meta: 'b' }];
    expect(valueOf({ column: 'meta', row: { id: 1, meta: 'old' }, keyColumns: ['id'] }, rows, [id, meta])).toBeNull();
  });

  test('nothing has a value while rows load, as those of the old page are still held', () => {
    const rows = [{ id: 1, meta: 'old page' }];
    expect(valueOf({ column: 'meta', row: rows[0]!, keyColumns: ['id'] }, rows, [id, meta], {}, true)).toBeNull();
  });

  test('a row without a key takes no staged value', () => {
    const row = { meta: 'stored' };
    expect(valueOf({ column: 'meta', row, keyColumns: [] }, [row], [meta], { undefined: { meta: 'other' } })).toEqual({
      value: 'stored',
    });
  });

  test('a pending value wins, NULL included', () => {
    const rows = [{ id: 1, meta: 'stored' }];
    const cell = { column: 'meta', row: rows[0]!, keyColumns: ['id'] };
    expect(valueOf(cell, rows, [id, meta], { 1: { meta: 'staged' } })).toEqual({ value: 'staged' });
    expect(valueOf(cell, rows, [id, meta], { 1: { meta: null } })).toEqual({ value: null });
    expect(valueOf(cell, rows, [id, meta], { 1: { other: 'x' } })).toEqual({ value: 'stored' });
  });
});

describe('a primary key that changes while a cell is active', () => {
  const byId: ColumnDefinition[] = [id, { name: 'code', type: 'integer' }, meta];
  const byCode: ColumnDefinition[] = [{ ...id, isPrimary: false }, { name: 'code', type: 'integer', isPrimary: true }, meta];
  const picked = { id: 7, code: 3, meta: 'picked' };
  const other = { id: 9, code: 7, meta: 'other' };
  const cell: ActiveCell = { column: 'meta', row: picked, keyColumns: ['id'] };

  test('a row still loaded shows the edit staged under its current key, not under the old one', () => {
    expect(valueOf(cell, [picked, other], byCode, { 3: { meta: 'mine' }, 7: { meta: 'not mine' } })).toEqual({ value: 'mine' });
    expect(valueOf(cell, [picked, other], byCode, { 7: { meta: 'not mine' } })).toEqual({ value: 'picked' });
  });

  test('after a reload the old key value matches no row under the new key columns', () => {
    const rows = [{ ...picked }, { ...other }];
    expect(valueOf(cell, rows, byCode)).toBeNull();
    expect(rows.map((row) => isPickedRow(cell, row, byCode, rowKeyText))).toEqual([false, false]);
    expect(valueOf(cell, rows, byId)).toEqual({ value: 'picked' });
  });

  test('a row still loaded is acted on by its current key', () => {
    expect(findActiveRow(cell, [picked, other], byId, rowKeyText)).toEqual({ row: picked, rowPk: 7 });
    expect(findActiveRow(cell, [picked, other], byCode, rowKeyText)).toEqual({ row: picked, rowPk: 3 });
  });

  test('a row still loaded has no key once the table has none', () => {
    const noKey = byId.map((column) => ({ ...column, isPrimary: false }));
    expect(findActiveRow(cell, [picked], noKey, rowKeyText)).toEqual({ row: picked, rowPk: undefined });
    expect(valueOf(cell, [picked], noKey, { 7: { meta: 'staged' } })).toEqual({ value: 'picked' });
    expect(findActiveRow(cell, [{ ...picked }], noKey, rowKeyText)).toBeNull();
  });

  test('a key that grows or shrinks by a column follows the row that is still loaded', () => {
    const both: ColumnDefinition[] = [id, { name: 'code', type: 'integer', isPrimary: true }, meta];
    expect(findActiveRow(cell, [picked], both, rowKeyText)?.rowPk).toEqual({ id: 7, code: 3 });
    expect(findActiveRow(cell, [{ ...picked }], both, rowKeyText)).toBeNull();
    const fromBoth: ActiveCell = { ...cell, keyColumns: ['id', 'code'] };
    expect(findActiveRow(fromBoth, [picked], byId, rowKeyText)?.rowPk).toBe(7);
    expect(findActiveRow(fromBoth, [{ ...picked }], byId, rowKeyText)).toBeNull();
  });

  test('a reloaded document is found by its object _id', () => {
    const columns: ColumnDefinition[] = [{ name: '_id', type: 'objectId', isPrimary: true }, meta];
    const load = () => ['a', 'b'].map((v) => ({ _id: { t: 'objectId', v }, meta: v }));
    const document: ActiveCell = { column: 'meta', row: load()[1]!, keyColumns: ['_id'] };
    expect(findActiveRow(document, load(), columns, documentCellCodec.rowKey ?? rowKeyText)?.rowPk).toEqual({
      t: 'objectId',
      v: 'b',
    });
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
    const cell: ActiveCell = { column: 'meta', row: rows[1]!, keyColumns: [] };
    expect(rows.map((row) => isPickedRow(cell, row, [meta], rowKey))).toEqual([false, true]);
  });

  test('a composite key is compared whole', () => {
    const cell: ActiveCell = { column: 'meta', row: { org: 1, id: 2 }, keyColumns: ['org', 'id'] };
    expect(isPickedRow(cell, { org: 1, id: 2 }, [org, id, meta], rowKey)).toBe(true);
    expect(isPickedRow(cell, { org: 1, id: 1 }, [org, id, meta], rowKey)).toBe(false);
  });

  test('a null key column identifies nothing but the row itself', () => {
    const row = { org: 1, id: null };
    const cell: ActiveCell = { column: 'meta', row, keyColumns: ['org', 'id'] };
    expect(isPickedRow(cell, row, [org, id, meta], rowKey)).toBe(true);
    expect(isPickedRow(cell, { ...row }, [org, id, meta], rowKey)).toBe(false);
  });
});
