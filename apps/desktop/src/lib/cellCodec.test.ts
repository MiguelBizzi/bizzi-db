import { describe, expect, test } from 'bun:test';
import type { ColumnDefinition } from '../types';
import { canOpenJson, CellParseError, resolveCellEdit, sqlCellCodec, type CellCodec } from './cellCodec';
import { formatCellValue, SET_COLUMN_DEFAULT } from './pendingChanges';
import { rowKeyText } from './rowKey';
import { cellClipboardText, cellFilterHint, filterFromCell, numericFilterOps } from './tableCellActions';
import { applySort } from './tableFilters';

const column: ColumnDefinition = { name: 'c', type: 'text' };
const long = 'y'.repeat(200);

describe('sqlCellCodec matches legacy grid behaviour', () => {
  const cases: Array<{
    name: string;
    value: unknown;
    display: { kind: string; text: string };
    editText: string;
    isJson: boolean;
  }> = [
    { name: 'null', value: null, display: { kind: 'null', text: 'NULL' }, editText: '', isJson: false },
    { name: 'undefined', value: undefined, display: { kind: 'null', text: 'NULL' }, editText: '', isJson: false },
    {
      name: 'SET_COLUMN_DEFAULT',
      value: SET_COLUMN_DEFAULT,
      display: { kind: 'default', text: 'DEFAULT' },
      editText: '',
      isJson: false,
    },
    { name: 'true', value: true, display: { kind: 'bool', text: 'TRUE' }, editText: 'true', isJson: false },
    { name: 'false', value: false, display: { kind: 'bool', text: 'FALSE' }, editText: 'false', isJson: false },
    { name: '0', value: 0, display: { kind: 'text', text: '0' }, editText: '0', isJson: false },
    { name: "'x'", value: 'x', display: { kind: 'text', text: 'x' }, editText: 'x', isJson: false },
    {
      name: '{a:1}',
      value: { a: 1 },
      display: { kind: 'json', text: '{"a":1}' },
      editText: '[object Object]',
      isJson: true,
    },
    { name: '[1]', value: [1], display: { kind: 'json', text: '[1]' }, editText: '1', isJson: true },
    {
      name: 'long object',
      value: { key: long },
      display: { kind: 'json', text: `${JSON.stringify({ key: long }).slice(0, 24)}...` },
      editText: '[object Object]',
      isJson: true,
    },
    { name: '200-char string', value: long, display: { kind: 'text', text: long }, editText: long, isJson: false },
  ];

  for (const c of cases) {
    test(c.name, () => {
      expect(sqlCellCodec.display(c.value, column)).toEqual(c.display as never);
      expect(sqlCellCodec.editText(c.value, column)).toBe(c.editText);
      expect(sqlCellCodec.isJson(c.value, column)).toBe(c.isJson);
      expect(sqlCellCodec.parse(c.editText, column, c.value)).toBe(c.editText);
      expect(sqlCellCodec.equal(c.value, c.value)).toBe(true);
      expect(sqlCellCodec.equal(c.value, c.editText)).toBe(String(c.value) === c.editText);
      expect(sqlCellCodec.clipboardText(c.value)).toBe(cellClipboardText(c.value));
      expect(sqlCellCodec.filterText(c.value)).toBe(filterFromCell('c', 'equals', c.value).value);
      expect(sqlCellCodec.insertText(c.value)).toBe(formatCellValue(c.value));
      expect(sqlCellCodec.searchText(c.value)).toBe(String(c.value ?? ''));
      expect(sqlCellCodec.isNull(c.value)).toBe(c.value === null || c.value === undefined);
      expect(sqlCellCodec.boolValue(c.value)).toBe(typeof c.value === 'boolean' ? c.value : null);
      expect(sqlCellCodec.rowKey?.(c.value)).toBe(rowKeyText(c.value));
      for (const type of ['int4', 'numeric', 'text']) {
        const typed = { ...column, type };
        expect(sqlCellCodec.isNumeric(c.value, typed)).toBe(
          c.value !== null && c.value !== undefined && numericFilterOps(typed).length > 0
        );
      }
    });
  }

  test('parse never throws and keeps the text unchanged', () => {
    expect(sqlCellCodec.parse('', column, null)).toBe('');
    expect(sqlCellCodec.parse('NULL', column, 'a')).toBe('NULL');
    expect(sqlCellCodec.parse(' 12 ', column, 12)).toBe(' 12 ');
  });

  test('equal compares text, so a typed "null" over NULL is no change', () => {
    expect(sqlCellCodec.equal(null, 'null')).toBe(true);
    expect(sqlCellCodec.equal(null, '')).toBe(false);
    expect(sqlCellCodec.equal(5, '5')).toBe(true);
    expect(sqlCellCodec.equal('5', '5 ')).toBe(false);
  });

  test('a saved JSON object is a change even when its text matches', () => {
    expect(sqlCellCodec.equal({ a: 1 }, { a: 1 })).toBe(false);
    expect(sqlCellCodec.equal({ a: 1 }, { b: 2 })).toBe(false);
  });

  test('sortKey orders like comparing the raw values', () => {
    expect(sqlCellCodec.sortKey(null)).toBeNull();
    expect(sqlCellCodec.sortKey(undefined)).toBeNull();
    expect(sqlCellCodec.sortKey(3)).toBe(3);
    expect(sqlCellCodec.sortKey('b')).toBe('b');
    expect(sqlCellCodec.sortKey(true)).toBe(1);
    expect(sqlCellCodec.sortKey(false)).toBe(0);
    expect(sqlCellCodec.sortKey([1, 2])).toBe('1,2');
  });

  test('has no extra Set as actions', () => {
    expect(sqlCellCodec.extraSetActions).toBeUndefined();
    expect(sqlCellCodec.allowsEmpty).toBeUndefined();
  });

  test('CellParseError is an Error with the user message', () => {
    const error = new CellParseError('Not a number');
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe('Not a number');
  });
});

describe('JSON columns that arrive as text', () => {
  const typed = (type: string): ColumnDefinition => ({ name: 'meta', type });
  const jsonb = typed('jsonb');
  const long = `{"k": "${'x'.repeat(50)}"}`;

  test.each([
    ['jsonb', '{"a": 1}', true],
    ['JSON', ' [1]', true],
    ['json', '\n{"a": 1}', true],
    ['jsonb', 'null', false],
    ['jsonb', '"{}"', false],
    ['jsonb', '', false],
    ['jsonb', null, false],
    ['jsonb', SET_COLUMN_DEFAULT, false],
    ['jsonb[]', '{"{\\"a\\": 1}"}', false],
    ['json[]', '{"{\\"a\\": 1}"}', false],
    ['text', '{"a": 1}', false],
  ])('%s holding %j is a JSON cell: %p', (type, value, expected) => {
    expect(sqlCellCodec.isJson(value, typed(type))).toBe(expected);
  });

  test('the cell previews its start', () => {
    expect(sqlCellCodec.display('{"a": 1}', jsonb)).toEqual({ kind: 'json', text: '{"a": 1}' });
    expect(sqlCellCodec.display(' \n[1]', jsonb)).toEqual({ kind: 'json', text: '[1]' });
    expect(sqlCellCodec.display(long, jsonb)).toEqual({ kind: 'json', text: `${long.slice(0, 24)}...` });
    expect(sqlCellCodec.display('{"a": 1}', typed('text'))).toEqual({ kind: 'text', text: '{"a": 1}' });
  });

  test('copying, filtering, searching and sorting use the whole text, never the preview', () => {
    expect(sqlCellCodec.clipboardText(long)).toBe(long);
    expect(filterFromCell('meta', 'equals', long, 'f', sqlCellCodec).value).toBe(long);
    expect(sqlCellCodec.searchText(long)).toBe(long);
    expect(sqlCellCodec.sortKey(long)).toBe(long);
    expect(sqlCellCodec.editText(long, jsonb)).toBe(long);
  });
});

describe('canOpenJson', () => {
  const notes: ColumnDefinition = { name: 'notes', type: 'nvarchar(max)' };

  test.each([
    ['{"a": 1}', true],
    [' [1, 2]\n', true],
    ['{ "a": 1 }', true],
    ['{\n  "a": 1\n}', true],
    ['{}', true],
    ['[1]', true],
    ['{a,b}', false],
    ['{1,2}', false],
    ['{{1},{2}}', false],
    ['hello', false],
    ['{"a": 1', false],
    ['[1}', false],
    ['{', false],
    ['', false],
    [null, false],
    [5, false],
  ])('%j in a text column can be opened: %p', (value, expected) => {
    expect(canOpenJson(value, notes, sqlCellCodec)).toBe(expected);
  });

  test('PostgreSQL array text is not JSON when a query result has no column type', () => {
    expect(canOpenJson('{a,b}', { name: 'tags', type: 'unknown' }, sqlCellCodec)).toBe(false);
  });

  test.each(['text[]', 'jsonb[]', 'json[]', 'integer[]'])('nothing in a %s column can be opened', (type) => {
    for (const value of ['{a,b}', '{}', '{"a b","c"}', '{"{\\"a\\": 1}"}', '[1]']) {
      expect(canOpenJson(value, { name: 'tags', type }, sqlCellCodec)).toBe(false);
    }
  });

  test('a JSON cell can be opened even when its text is cut short', () => {
    expect(canOpenJson('{"a": 1', { name: 'meta', type: 'jsonb' }, sqlCellCodec)).toBe(true);
    expect(canOpenJson({ a: 1 }, notes, sqlCellCodec)).toBe(true);
  });
});

describe('resolveCellEdit', () => {
  const strict: CellCodec = {
    ...sqlCellCodec,
    parse(text) {
      if (!/^\d+$/.test(text)) throw new CellParseError('Must be a number.');
      return Number(text);
    },
    equal: (a, b) => a === b,
  };

  test('stages a changed value and skips an unchanged one', () => {
    expect(resolveCellEdit(sqlCellCodec, column, 'a', 'b', 'enter')).toEqual({ kind: 'stage', value: 'b' });
    expect(resolveCellEdit(sqlCellCodec, column, 'a', 'a', 'blur')).toEqual({ kind: 'unchanged' });
    expect(resolveCellEdit(strict, column, 1, '2', 'blur')).toEqual({ kind: 'stage', value: 2 });
  });

  test('without a column the typed text is staged as is', () => {
    expect(resolveCellEdit(strict, undefined, 1, 'x', 'enter')).toEqual({ kind: 'stage', value: 'x' });
  });

  test('Enter on bad text keeps the editor open; blur cancels it', () => {
    expect(resolveCellEdit(strict, column, 1, 'x', 'enter')).toEqual({
      kind: 'invalid',
      message: 'Must be a number.',
      keepEditing: true,
    });
    expect(resolveCellEdit(strict, column, 1, 'x', 'blur')).toEqual({
      kind: 'invalid',
      message: 'Must be a number.',
      keepEditing: false,
    });
  });

  test('other errors are not swallowed', () => {
    const broken: CellCodec = {
      ...sqlCellCodec,
      parse() {
        throw new TypeError('bug');
      },
    };
    expect(() => resolveCellEdit(broken, column, 1, 'x', 'enter')).toThrow(TypeError);
  });
});

describe('cell data never takes the UI locale', () => {
  const numeric: ColumnDefinition = { name: 'amount', type: 'numeric' };
  const stamp: ColumnDefinition = { name: 'created_at', type: 'timestamp' };

  test('the codec takes no locale or translator, so its output is the English fixture', () => {
    expect(sqlCellCodec.display.length).toBeLessThanOrEqual(2);
    expect(sqlCellCodec.editText.length).toBeLessThanOrEqual(2);
    expect(sqlCellCodec.clipboardText.length).toBe(1);
    expect(sqlCellCodec.display(1234.5, numeric)).toEqual({ kind: 'text', text: '1234.5' });
    expect(sqlCellCodec.editText(1234.5, numeric)).toBe('1234.5');
    expect(sqlCellCodec.clipboardText(1234.5)).toBe('1234.5');
    expect(sqlCellCodec.insertText(1234.5)).toBe('1234.5');
    expect(sqlCellCodec.display('2026-11-14 10:00:00', stamp)).toEqual({
      kind: 'text',
      text: '2026-11-14 10:00:00',
    });
    expect(sqlCellCodec.clipboardText('2026-11-14 10:00:00')).toBe('2026-11-14 10:00:00');
  });

  test('the cell filter hint quotes the value as typed', () => {
    expect(cellFilterHint(1234.5, sqlCellCodec)).toBe('"1234.5"');
  });
});

describe('sorting numeric columns', () => {
  const sorted = (type: string, values: unknown[], direction: 'ASC' | 'DESC' = 'ASC') =>
    applySort(values.map((v) => ({ v })), { column: 'v', direction }, sqlCellCodec, [{ name: 'v', type }]).map(
      (row) => row.v
    );

  /** Sorts from several starting orders, as a tie would keep whichever came first. */
  function expectOrder(type: string, ascending: unknown[]) {
    const descending = [...ascending].reverse();
    const rotated = [...ascending.slice(2), ...ascending.slice(0, 2)];
    for (const start of [ascending, descending, rotated]) {
      expect(sorted(type, start)).toEqual(ascending);
      expect(sorted(type, start, 'DESC')).toEqual(descending);
    }
  }

  // Drivers send integers up to 2^53 - 1 as numbers and larger ones as text.
  test('orders bigints past 2^53 exactly', () => {
    expectOrder('bigint', [12, '9007199254740992', '9007199254740993', '9007199254740994', '9007199254740995']);
  });

  test('orders negative, small and large bigints together', () => {
    expectOrder('bigint', [
      '-9223372036854775808',
      '-9223372036854775807',
      '-9007199254740993',
      '-9007199254740992',
      -9007199254740991,
      -5,
      0,
      7,
      9007199254740991,
      '9007199254740992',
      '9223372036854775806',
      '9223372036854775807',
    ]);
  });

  test('orders numeric(30,20) values that differ in their last digits', () => {
    expectOrder('numeric(30,20)', [
      '-1.00000000000000000020',
      '-1.00000000000000000010',
      '0.00000000000000000001',
      '1.00000000000000000010',
      '1.00000000000000000020',
      '1.00000000000000000030',
      '9.50000000000000000000',
      '10.25000000000000000000',
      '1234567890.00000000000000000001',
      '1234567890.00000000000000000002',
    ]);
  });

  test('orders scientific notation by its value', () => {
    expectOrder('numeric', ['-1e400', '-2E+3', '1.5e-7', '0.001', '2e3', '2000.00000000000000000001', '1e400', '1.1e400']);
  });

  test.each([
    ['0', '-0'],
    ['0.000', '-0.0'],
    ['0e5', '0'],
    ['1.50', '1.5'],
    ['007', '7'],
    ['.5', '0.5'],
    ['5.', '5'],
    ['+5', '5'],
    [' 5 ', '5'],
    ['1200', '1.2e3'],
    [5, '5.00'],
    [1e21, '1000000000000000000000'],
  ])('%j and %j tie, so they keep the order they came in', (a, b) => {
    expect(sorted('numeric', [a, b])).toEqual([a, b]);
    expect(sorted('numeric', [b, a])).toEqual([b, a]);
  });

  test('keeps NULL first, and NaN and Infinity at the ends', () => {
    expectOrder('numeric', [null, '-Infinity', '-9007199254740993', 3, '9007199254740993', 'Infinity']);
    expectOrder('numeric', [null, '-Infinity', '1e400', 'NaN']);
    expect(sorted('numeric', ['NaN', 'Infinity'])).toEqual(['NaN', 'Infinity']);
  });

  test('keeps empty cells at zero and text that is no number in character order', () => {
    expectOrder('numeric', ['-1', '', '1']);
    expectOrder('money', ['$1.00', '$10.00', '$9.00']);
    expect(sorted('numeric', ['5', 'abc'])).toEqual(['5', 'abc']);
    expect(sorted('numeric', ['abc', '5'])).toEqual(['abc', '5']);
  });

  test('leaves digits in a text column in character order', () => {
    expectOrder('text', ['10', '9', '9007199254740993']);
  });
});
