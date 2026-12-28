import { describe, expect, test } from 'bun:test';
import { createFormatters } from '@db/i18n';
import type { ColumnDefinition } from '../types';
import { SET_COLUMN_DEFAULT } from './pendingChanges';
import { sqlCellCodec } from './cellCodec';
import {
  canSetDefault,
  canSetEmpty,
  canSetNull,
  cellClipboardText,
  cellFilterChoices,
  cellFilterHint,
  filterFromCell,
  numericFilterOps,
  tableFooterRange,
  truncateLabel,
} from './tableCellActions';
import { tEn, translatorFor } from '../i18n';

function column(name: string, extras: Partial<ColumnDefinition> = {}): ColumnDefinition {
  return { name, type: 'text', ...extras };
}

const allowed = { isView: false, isPendingDelete: false };

describe('cellClipboardText', () => {
  test('copies empty for null/undefined, JSON for objects, and strings otherwise', () => {
    expect(cellClipboardText(null)).toBe('');
    expect(cellClipboardText(undefined)).toBe('');
    expect(cellClipboardText({ a: 1 })).toBe('{"a":1}');
    expect(cellClipboardText(true)).toBe('true');
    expect(cellClipboardText(42)).toBe('42');
    expect(cellClipboardText('Ada')).toBe('Ada');
    expect(cellClipboardText(SET_COLUMN_DEFAULT)).toBe('');
  });
});

describe('truncateLabel', () => {
  test('keeps short text and truncates long values for menu labels', () => {
    expect(truncateLabel('Ada', 32)).toBe('Ada');
    expect(truncateLabel('x'.repeat(40), 32)).toBe(`${'x'.repeat(31)}…`);
  });
});

describe('filterFromCell', () => {
  test('equals/not-equals/contains use the full cell value', () => {
    expect(filterFromCell('name', 'equals', 'Ada', 'f1')).toEqual({
      id: 'f1',
      column: 'name',
      operator: '=',
      value: 'Ada',
      enabled: true,
    });
    expect(filterFromCell('name', 'notEquals', 'Ada', 'f2').operator).toBe('!=');
    expect(filterFromCell('name', 'contains', 'Ad', 'f3')).toMatchObject({
      operator: 'LIKE',
      value: 'Ad',
    });
  });

  test('maps null cells to IS NULL / IS NOT NULL', () => {
    expect(filterFromCell('role', 'equals', null, 'f1')).toMatchObject({
      operator: 'IS NULL',
      value: '',
    });
    expect(filterFromCell('role', 'notEquals', undefined, 'f2')).toMatchObject({
      operator: 'IS NOT NULL',
      value: '',
    });
  });

  test('greater/less than stringify the numeric value', () => {
    expect(filterFromCell('age', 'gt', 35, 'f1')).toMatchObject({ operator: '>', value: '35' });
    expect(filterFromCell('age', 'lt', 35, 'f2')).toMatchObject({ operator: '<', value: '35' });
  });

  test('asks the codec for the value text and for null', () => {
    const codec = {
      filterText: (value: unknown) => `<${(value as { v: string }).v}>`,
      isNull: (value: unknown) => (value as { v: string | null }).v === null,
    };
    expect(filterFromCell('c', 'equals', { v: 'a' }, 'f1', codec)).toMatchObject({ operator: '=', value: '<a>' });
    expect(filterFromCell('c', 'equals', { v: null }, 'f1', codec)).toMatchObject({ operator: 'IS NULL', value: '' });
    expect(filterFromCell('c', 'notEquals', { v: null }, 'f1', codec)).toMatchObject({ operator: 'IS NOT NULL' });
  });
});

describe('cellFilterHint', () => {
  const sql = { isNull: (v: unknown) => v === null || v === undefined, clipboardText: cellClipboardText };

  test('matches the SQL menu hints', () => {
    expect(cellFilterHint(null, sql)).toBe('NULL');
    expect(cellFilterHint(undefined, sql)).toBe('NULL');
    expect(cellFilterHint(SET_COLUMN_DEFAULT, sql)).toBe('DEFAULT');
    expect(cellFilterHint('Ada', sql)).toBe('"Ada"');
    expect(cellFilterHint(35, sql)).toBe('"35"');
    expect(cellFilterHint({ a: 1 }, sql)).toBe('"{"a":1}"');
    expect(cellFilterHint('x'.repeat(40), sql)).toBe(`"${'x'.repeat(31)}…"`);
  });

  test('uses the codec for null and object text', () => {
    const codec = {
      isNull: (v: unknown) => (v as { t?: string }).t === 'null',
      clipboardText: (v: unknown) => (v as { v: string }).v,
    };
    expect(cellFilterHint({ t: 'null' }, codec)).toBe('NULL');
    expect(cellFilterHint({ t: 'string', v: 'Ada' }, codec)).toBe('"Ada"');
  });
});

describe('cellFilterChoices', () => {
  const age = column('age', { type: 'int4' });
  const enabled = (value: unknown, col: ColumnDefinition) =>
    cellFilterChoices(value, col, sqlCellCodec).map(({ op, disabled }) => [op, !disabled]);

  test('a staged DEFAULT has no value to filter by, in any comparison', () => {
    expect(enabled(SET_COLUMN_DEFAULT, age)).toEqual([
      ['equals', false],
      ['notEquals', false],
      ['contains', false],
      ['gt', false],
      ['lt', false],
    ]);
  });

  test('a value can be compared, by size too in a numeric column', () => {
    expect(enabled(35, age)).toEqual([
      ['equals', true],
      ['notEquals', true],
      ['contains', true],
      ['gt', true],
      ['lt', true],
    ]);
    expect(enabled('Ada', column('name'))).toEqual([
      ['equals', true],
      ['notEquals', true],
      ['contains', true],
    ]);
  });

  test('NULL can only be equal or not', () => {
    expect(enabled(null, age)).toEqual([
      ['equals', true],
      ['notEquals', true],
      ['contains', false],
    ]);
  });
});

describe('numericFilterOps', () => {
  test('exposes greater/less than only for integer and decimal columns', () => {
    expect(numericFilterOps(column('age', { type: 'int4' }))).toEqual(['gt', 'lt']);
    expect(numericFilterOps(column('amount', { type: 'numeric' }))).toEqual(['gt', 'lt']);
    expect(numericFilterOps(column('name', { type: 'text' }))).toEqual([]);
    expect(numericFilterOps(column('ok', { type: 'boolean' }))).toEqual([]);
  });
});

describe('set-as eligibility', () => {
  test('blocks empty/null/default on views and pending-delete rows', () => {
    const name = column('name', { isNullable: true, defaultValue: "'x'" });
    expect(canSetEmpty(allowed)).toBe(true);
    expect(canSetEmpty({ isView: true, isPendingDelete: false })).toBe(false);
    expect(canSetEmpty({ isView: false, isPendingDelete: true })).toBe(false);
    expect(canSetNull(name, { isView: true, isPendingDelete: false })).toBe(false);
    expect(canSetDefault(name, { isView: false, isPendingDelete: true })).toBe(false);
  });

  test('null requires a nullable column; default requires a column default', () => {
    const required = column('email', { isNullable: false });
    const optional = column('bio', { isNullable: true });
    const withDefault = column('role', { defaultValue: "'customer'" });
    expect(canSetNull(required, allowed)).toBe(false);
    expect(canSetNull(optional, allowed)).toBe(true);
    expect(canSetDefault(required, allowed)).toBe(false);
    expect(canSetDefault(withDefault, allowed)).toBe(true);
  });
});

describe('tableFooterRange', () => {
  test('keeps the existing range copy and appends a selection count', () => {
    const en = createFormatters('en');
    expect(tableFooterRange({ rowCount: 0, rangeStart: 0, rangeEnd: 0, selectedCount: 0 }, tEn, en)).toBe(
      'No rows'
    );
    expect(
      tableFooterRange({ rowCount: 5000, rangeStart: 1, rangeEnd: 50, selectedCount: 0 }, tEn, en)
    ).toBe('Showing 1–50 of 5,000');
    expect(
      tableFooterRange({ rowCount: 5000, rangeStart: 1, rangeEnd: 50, selectedCount: 3 }, tEn, en)
    ).toBe('Showing 1–50 of 5,000 (3 selected)');
    expect(
      tableFooterRange({ rowCount: -1, rangeStart: 1, rangeEnd: -1, selectedCount: 0 }, tEn, en)
    ).toBe('');
    expect(
      tableFooterRange({ rowCount: -1, rangeStart: 1, rangeEnd: -1, selectedCount: 2 }, tEn, en)
    ).toBe('2 selected');
  });
});

describe('tableFooterRange without a known end', () => {
  const page = { rowCount: null, rangeStart: 51, rangeEnd: 100, selectedCount: 0 };

  test('says the total is unknown', () => {
    expect(tableFooterRange(page)).toBe('Showing 51–100, total unknown');
    expect(tableFooterRange({ ...page, selectedCount: 2 })).toBe('Showing 51–100, total unknown (2 selected)');
    expect(tableFooterRange(page, translatorFor('pt-BR').t)).toBe('Mostrando 51–100, total desconhecido');
    expect(tableFooterRange(page, translatorFor('es').t)).toBe('Mostrando 51–100, total desconocido');
  });

  test('says so for a page past the end', () => {
    expect(tableFooterRange({ ...page, rangeEnd: 50, emptyPage: true })).toBe('No rows on this page');
    expect(tableFooterRange({ ...page, rowCount: 40, emptyPage: true })).toBe('No rows on this page');
  });

  test('gives no range while the page loads', () => {
    expect(tableFooterRange({ ...page, rangeEnd: 50 })).toBe('');
  });
});

describe('tableFooterRange localized', () => {
  test('English counts group like the old toLocaleString() call', () => {
    expect(tableFooterRange({ rowCount: 5000, rangeStart: 1000, rangeEnd: 1050, selectedCount: 0 })).toBe(
      `Showing ${(1000).toLocaleString()}–${(1050).toLocaleString()} of ${(5000).toLocaleString()}`
    );
  });

  test('uses the locale for counts and the selection phrase', () => {
    const pt = translatorFor('pt-BR').t;
    expect(tableFooterRange({ rowCount: 5000, rangeStart: 1, rangeEnd: 50, selectedCount: 3 }, pt, createFormatters('pt-BR'))).toBe(
      'Mostrando 1–50 de 5.000 (3 selecionadas)'
    );
    expect(tableFooterRange({ rowCount: 0, rangeStart: 0, rangeEnd: 0, selectedCount: 0 }, pt)).toBe(
      'Nenhuma linha'
    );
  });
});

describe('tableFooterRange for 1–100 of 1234', () => {
  const counts = { rowCount: 1234, rangeStart: 1, rangeEnd: 100, selectedCount: 0 };

  test('Portuguese groups with dots', () => {
    expect(tableFooterRange(counts, translatorFor('pt-BR').t, createFormatters('pt-BR'))).toBe(
      'Mostrando 1–100 de 1.234'
    );
  });
});
