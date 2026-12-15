import { describe, expect, test } from 'bun:test';
import type { FilterClause } from '../types';
import {
  columnsDefineView,
  pruneCellToColumns,
  pruneFiltersToColumns,
  pruneHiddenColumns,
  pruneSortToColumns,
} from './gridViewState';

const columns = ['id', 'email', 'created_at'];

const filter = (id: string, column: string): FilterClause => ({
  id,
  column,
  operator: '=',
  value: 'x',
  enabled: true,
});

describe('pruneHiddenColumns', () => {
  test('drops names that are no longer columns', () => {
    expect(pruneHiddenColumns(['email', 'legacy'], columns)).toEqual(['email']);
  });

  test('keeps the same array when every name still exists', () => {
    const hidden = ['email'];
    expect(pruneHiddenColumns(hidden, columns)).toBe(hidden);
  });

  test('a renamed column is no longer hidden under its new name', () => {
    expect(pruneHiddenColumns(['email'], ['id', 'mail', 'created_at'])).toEqual([]);
  });
});

describe('pruneSortToColumns', () => {
  test('clears a sort on a column that is gone', () => {
    expect(pruneSortToColumns({ column: 'legacy', direction: 'ASC' }, columns)).toBeNull();
  });

  test('keeps the same sort when the column exists', () => {
    const sort = { column: 'email', direction: 'DESC' as const };
    expect(pruneSortToColumns(sort, columns)).toBe(sort);
  });

  test('null stays null', () => {
    expect(pruneSortToColumns(null, columns)).toBeNull();
  });
});

describe('pruneFiltersToColumns', () => {
  test('removes rules on columns that are gone', () => {
    const kept = filter('a', 'email');
    expect(pruneFiltersToColumns([kept, filter('b', 'legacy')], columns)).toEqual([kept]);
  });

  test('keeps the same array when every rule still applies', () => {
    const filters = [filter('a', 'email')];
    expect(pruneFiltersToColumns(filters, columns)).toBe(filters);
  });
});

describe('pruneCellToColumns', () => {
  test('clears a cell whose column is gone', () => {
    expect(pruneCellToColumns({ rowPk: 1, column: 'legacy' }, columns)).toBeNull();
  });

  test('keeps the same cell when the column exists', () => {
    const cell = { rowPk: 1, column: 'email' };
    expect(pruneCellToColumns(cell, columns)).toBe(cell);
  });

  test('null stays null', () => {
    expect(pruneCellToColumns(null, columns)).toBeNull();
  });
});

describe('columnsDefineView', () => {
  test('a relational table\'s columns are its schema', () => {
    expect(columnsDefineView(undefined)).toBe(true);
    expect(columnsDefineView('relational')).toBe(true);
  });

  test('a collection\'s columns are a sample, so filters on other paths stay valid', () => {
    expect(columnsDefineView('document')).toBe(false);
  });
});
