import { describe, expect, test } from 'bun:test';
import type { ImportCell, ImportFormat } from '@db/shared';
import type { ColumnDefinition, DatabaseDialect } from '../../types';
import { convertCell, type CellIssue, type InsertValue } from './convertCell';

type Expected = InsertValue | CellIssue;
type Case = [type: string, cell: ImportCell, expected: Expected];

const text = (v: string): InsertValue => ({ k: 'text', v });
const bool = (v: boolean): InsertValue => ({ k: 'bool', v });
const hex = (v: string): InsertValue => ({ k: 'hex', v });
const bits = (v: string): InsertValue => ({ k: 'bits', v });
const nul: InsertValue = { k: 'null' };
const fallback: InsertValue = { k: 'default' };
const json = (source: string): ImportCell => ({ json: source });
const num = (digits: string): ImportCell => ({ number: digits });
const missing: ImportCell = { missing: true };

function column(type: string, extras: Partial<ColumnDefinition> = {}): ColumnDefinition {
  return { name: 'c', type, ...extras };
}

function expectResult(
  target: ColumnDefinition,
  cell: ImportCell,
  expected: Expected,
  emptyAsNull = false,
  format: ImportFormat = 'csv',
  dialect: DatabaseDialect = 'PostgreSQL'
) {
  expect(convertCell(cell, target, { dialect, emptyAsNull, format })).toEqual(
    typeof expected === 'string' ? { issue: expected } : { value: expected }
  );
}

function table(name: string, cases: Case[], dialect: DatabaseDialect = 'PostgreSQL') {
  describe(name, () => {
    test.each(cases)('%s from %j', (type, cell, expected) => {
      expectResult(column(type), cell, expected, false, 'csv', dialect);
    });
  });
}

table('integers', [
  ['bigint', '9007199254740993', text('9007199254740993')],
  ['integer', ' 42 ', text('42')],
  ['integer', '1.5', 'wholeNumber'],
  ['integer', 'abc', 'wholeNumber'],
  ['integer', '2147483648', 'outOfRange'],
  ['integer', '-2147483648', text('-2147483648')],
  ['integer', true, 'wholeNumber'],
  ['int2', '32768', 'outOfRange'],
  ['smallint', '-32768', text('-32768')],
  ['mediumint', '8388608', 'outOfRange'],
  ['mediumint unsigned', '16777215', text('16777215')],
  ['int unsigned', '4294967295', text('4294967295')],
  ['int unsigned', '-1', 'outOfRange'],
  ['int(10) unsigned zerofill', '4294967296', 'outOfRange'],
  ['bigint', '9223372036854775808', 'outOfRange'],
  ['bigint unsigned', '18446744073709551615', text('18446744073709551615')],
  ['bigserial', '-9223372036854775808', text('-9223372036854775808')],
  ['tinyint unsigned', '-1', 'outOfRange'],
  ['tinyint(1)', true, bool(true)],
  ['tinyint(1)', '1', text('1')],
]);

table('exact numbers', [
  ['numeric(10,2)', '1.10', text('1.10')],
  ['numeric(10,2)', '1e3', text('1000')],
  ['numeric(10,2)', '1.5e-1', text('0.15')],
  ['numeric', '-12.5E+1', text('-125')],
  ['numeric', '1.2345e2', text('123.45')],
  ['numeric(10,2)', '1.234,56', 'number'],
  ['numeric(10,2)', 'NaN', 'number'],
  ['numeric', '1e999999999', 'outOfRange'],
  ['numeric', '1e-999999999', 'outOfRange'],
  ['numeric(10,2)', '99999999.999', 'tooPrecise'],
  ['numeric(10,2)', '1.500', text('1.500')],
  ['numeric(10,2)', '1.005', 'tooPrecise'],
  ['numeric(10,2)', '1e-3', 'tooPrecise'],
  ['decimal(5)', '1.5', 'tooPrecise'],
  ['decimal(5)', '1.0', text('1.0')],
  ['numeric', '0.123456789012345678', text('0.123456789012345678')],
  ['numeric(2,4)', '0.0012', text('0.0012')],
  ['numeric(3,-2)', '12300', text('12300')],
  ['numeric(3,-2)', '12340', 'tooPrecise'],
  ['numeric(10,2)', '100000000', 'outOfRange'],
  ['numeric(10,2)', '1e8', 'outOfRange'],
  ['numeric(10,2)', '000000001.5', text('000000001.5')],
  ['decimal(2,2)', '0.5', text('0.5')],
  ['decimal(5)', '100000', 'outOfRange'],
  ['decimal(10,2) unsigned', '-1', 'outOfRange'],
  ['money', '1e2', text('100')],
  ['smallmoney', '-3.50', text('-3.50')],
]);

table('floating point numbers', [
  ['double precision', '1e3', text('1e3')],
  ['real', '-1.5E-7', text('-1.5E-7')],
  ['float', 'NaN', text('NaN')],
  ['double', '-Infinity', text('-Infinity')],
  ['float(24)', 'inf', 'number'],
  ['float', '1e999', 'outOfRange'],
  ['float', '1,5', 'number'],
  ['float unsigned', '-1', 'outOfRange'],
]);

table('whole numbers a floating point column would change', [
  ['double precision', '9007199254740993', 'tooPrecise'],
  ['float', num('9007199254740993'), 'tooPrecise'],
  ['float(53)', '-9007199254740993.00', 'tooPrecise'],
  ['double', '9007199254740.993e3', 'tooPrecise'],
  ['double', '9007199254740992', text('9007199254740992')],
  ['double', '1152921504606846976', text('1152921504606846976')],
  ['double', '1e23', text('1e23')],
  ['double', '0.1234567890123456789', text('0.1234567890123456789')],
  ['double', '1234567.1234567890123', text('1234567.1234567890123')],
  ['double', '1e-400', 'tooPrecise'],
  ['double', '0e-400', text('0e-400')],
  ['double', '1e-99999999999999999999', 'tooPrecise'],
  ['double', `1${'0'.repeat(200)}1`, 'tooPrecise'],
  ['real', '16777217', 'tooPrecise'],
  ['float4', '16777216', text('16777216')],
  ['float(24)', '16777217', 'tooPrecise'],
  ['float(25)', '16777217', text('16777217')],
  ['float(20,2)', '16777217', 'tooPrecise'],
  ['real', '1e23', text('1e23')],
  ['real', '0.123456789', text('0.123456789')],
  ['real', '1e-60', 'tooPrecise'],
  ['real', '1e39', 'outOfRange'],
  ['real[]', json('[1.5,16777217]'), 'tooPrecise'],
]);

table('integers and floats on MySQL', [
  ['tinyint', '-128', text('-128')],
  ['tinyint', '127', text('127')],
  ['tinyint', '128', 'outOfRange'],
  ['tinyint(4)', '200', 'outOfRange'],
  ['tinyint unsigned', '255', text('255')],
  ['tinyint(1)', 'true', bool(true)],
  ['tinyint(1)', ' FALSE ', bool(false)],
  ['tinyint', 'True', bool(true)],
  ['tinyint(1)', '2', text('2')],
  ['tinyint(1)', 'yes', 'wholeNumber'],
  ['smallint', 'true', 'wholeNumber'],
  ['float', '123456', text('123456')],
  ['float', '123456789', 'tooPrecise'],
  ['float', '1234567', 'tooPrecise'],
  ['float', '123456000', text('123456000')],
  ['float', '1.234567e6', 'tooPrecise'],
  ['float', '1234567.5', 'tooPrecise'],
  ['float', '0.123456789', text('0.123456789')],
  ['float(10,2)', '1234567', 'tooPrecise'],
  ['double', '123456789', text('123456789')],
  ['float(53)', '123456789', text('123456789')],
], 'MySQL');

table('integers and floats on SQL Server', [
  ['tinyint', '255', text('255')],
  ['tinyint', '256', 'outOfRange'],
  ['tinyint', '-1', 'outOfRange'],
  ['tinyint', 'true', bool(true)],
  ['float', '123456789', text('123456789')],
  ['real', '16777216', text('16777216')],
], 'SQLServer');

table('money on PostgreSQL', [
  ['money', '1.239', 'tooPrecise'],
  ['money', '1.2300', text('1.2300')],
]);

table('money on SQL Server', [
  ['money', '1.00005', 'tooPrecise'],
  ['smallmoney', '1.23450', text('1.23450')],
], 'SQLServer');

table('fractions of a second on PostgreSQL', [
  ['timestamp without time zone', '2026-01-31 10:00:00.1234567', 'tooPrecise'],
  ['timestamp without time zone', '2026-01-31 10:00:00.123456', text('2026-01-31T10:00:00.123456')],
  ['timestamp without time zone', '2026-01-31 10:00:00.123456000', text('2026-01-31T10:00:00.123456')],
  ['timestamp(0) without time zone', '2026-01-31 10:00:00.9', 'tooPrecise'],
  ['timestamp(0) without time zone', '2026-01-31 10:00:00.000', text('2026-01-31T10:00:00')],
  ['timestamp(3) with time zone', '2026-01-31 10:00:00.1234+00', 'tooPrecise'],
  ['timestamp(3) with time zone', '2026-01-31 10:00:00.1230+00', text('2026-01-31 10:00:00.123+00')],
  ['time(3) without time zone', '10:00:00.1234', 'tooPrecise'],
  ['time without time zone', '10:00:00.123456', text('10:00:00.123456')],
  ['timestamp(0) without time zone[]', json('["2026-01-31 10:00:00.9"]'), 'tooPrecise'],
]);

table('fractions of a second on MySQL', [
  ['datetime', '2024-12-31 23:59:59.900', 'tooPrecise'],
  ['datetime', '2024-12-31T23:59:59.000Z', text('2024-12-31T23:59:59')],
  ['timestamp', '2024-12-31 23:59:59.1', 'tooPrecise'],
  ['datetime(3)', '2024-12-31 23:59:59.123', text('2024-12-31T23:59:59.123')],
  ['datetime(3)', '2024-12-31 23:59:59.1239', 'tooPrecise'],
  ['time', '10:00:00.7', 'tooPrecise'],
  ['time', '10:00:00.0', text('10:00:00')],
  ['time(1)', '10:00:00.7', text('10:00:00.7')],
], 'MySQL');

table('fractions of a second on SQL Server', [
  ['datetime', '2026-01-31T10:00:00.1234567', text('2026-01-31T10:00:00.123')],
  ['datetime2(7)', '2026-01-31T10:00:00.1234567', text('2026-01-31T10:00:00.1234567')],
  ['datetime2(7)', '2026-01-31T10:00:00.123456700', text('2026-01-31T10:00:00.1234567')],
  ['datetime2(7)', '2026-01-31T10:00:00.12345678', 'tooPrecise'],
  ['datetime2(3)', '2026-01-31T10:00:00.1234', 'tooPrecise'],
  ['datetimeoffset(0)', '2026-01-31T10:00:00.5Z', 'tooPrecise'],
  ['datetimeoffset(7)', '2026-01-31T10:00:00.123456700Z', text('2026-01-31T10:00:00.1234567Z')],
  ['time(0)', '10:00:00.7', 'tooPrecise'],
  ['time(7)', '10:00:00.12345678', 'tooPrecise'],
  ['smalldatetime', '2026-01-31 10:00:00.000', text('2026-01-31T10:00:00')],
  ['smalldatetime', '2026-01-31 10:00', text('2026-01-31T10:00:00')],
  ['smalldatetime', '2026-01-31 10:00:29', 'tooPrecise'],
  ['smalldatetime', '2026-01-31 10:00:00.5', 'tooPrecise'],
], 'SQLServer');

table('booleans and bit strings', [
  ['boolean', 'yes', bool(true)],
  ['boolean', 'F', bool(false)],
  ['bit', '0', bool(false)],
  ['bit', 'maybe', 'boolean'],
  ['boolean', false, bool(false)],
  ['bit(3)', '101', bits('101')],
  ['bit(3)', '2', 'binary'],
  ['bit(3)', '1010', 'tooLong'],
  ['bit(1)', true, bits('1')],
  ['bit(1)', 'yes', bits('1')],
  ['bit(1)', 'F', bits('0')],
  ['bit(1)', '2', 'binary'],
  ['bit varying(5)', '10', bits('10')],
]);

table('date-times without a time zone', [
  ['timestamp without time zone', '2026-01-31T10:00:00.000Z', text('2026-01-31T10:00:00.000')],
  ['datetime', '2026-01-31T10:00:00.000Z', text('2026-01-31T10:00:00.000')],
  ['datetime', '2026-01-31T10:00:00-03:00', 'timeZone'],
  ['timestamp', '2026-01-31 10:00:00+00', 'timeZone'],
  ['datetime', '2026-02-30', 'date'],
  ['datetime', '31/01/2026', 'date'],
  ['datetime', '2024-02-29', text('2024-02-29T00:00:00')],
  ['timestamp(3) without time zone', '2026-01-31 10:00', text('2026-01-31T10:00:00')],
  ['datetime(6)', '2026-01-31 10:00:00.123456', text('2026-01-31T10:00:00.123456')],
  ['datetime', '2026-01-31T25:00:00', 'date'],
  ['datetime', '2026-01-31T10:60:00', 'date'],
]);

table('date-times with a time zone', [
  ['timestamp with time zone', '2026-01-31T10:00:00-03:00', text('2026-01-31T10:00:00-03:00')],
  ['datetimeoffset(7)', '2026-01-31T10:00:00-03:00', text('2026-01-31T10:00:00-03:00')],
  ['timestamptz', '2026-01-31 10:00:00.5+00', text('2026-01-31 10:00:00.5+00')],
  ['datetimeoffset', '2026-01-31 10:00:00+00', 'date'],
  ['datetimeoffset', '2026-01-31T10:00-03:00', text('2026-01-31T10:00:00-03:00')],
  ['datetimeoffset', '2026-01-31t10:00:00z', text('2026-01-31T10:00:00Z')],
  ['timestamp with time zone', '2026-01-31T10:00:00+99:00', 'date'],
  ['timestamp with time zone', '2026-13-01T10:00:00Z', 'date'],
]);

table('dates and times', [
  ['date', '2026-01-31', text('2026-01-31')],
  ['date', '2026-01-31T00:00:00.000Z', text('2026-01-31')],
  ['date', '2026-01-31 00:00', text('2026-01-31')],
  ['date', '2026-01-31T10:00:00', 'date'],
  ['date', '2026-01-31T00:00:00-03:00', 'date'],
  ['date', '1900-02-29', 'date'],
  ['time', '23:59', text('23:59')],
  ['time(7)', '10:00:00.123', text('10:00:00.123')],
  ['time without time zone', '24:00', 'date'],
  ['time', '2026-01-31T10:00:00', 'date'],
]);

table('uuid and json', [
  ['uuid', 'x', 'uuid'],
  ['uniqueidentifier', 'x', 'uuid'],
  ['uuid', ' 6F9619FF-8B86-D011-B42D-00C04FC964FF ', text('6F9619FF-8B86-D011-B42D-00C04FC964FF')],
  ['jsonb', json('{"n":9007199254740993}'), text('{"n":9007199254740993}')],
  ['jsonb', '{bad', 'json'],
  ['json', true, text('true')],
]);

table('text', [
  ['text', '007', text('007')],
  ['text', '\\x41', text('\\x41')],
  ['text', json('[1]'), text('[1]')],
  ['text', true, text('true')],
  ['nvarchar(max)', 'a'.repeat(9000), text('a'.repeat(9000))],
  ['character varying', ' a ', text(' a ')],
  ['character varying(3)', 'abcd', 'tooLong'],
  ['character varying(3)', 'ação'.slice(0, 3), text('açã')],
  ['nchar(2)', '😀😀', text('😀😀')],
]);

table('binary', [
  ['bytea', '\\x00ff', hex('00ff')],
  ['varbinary(8)', '0x00FF', hex('00FF')],
  ['bytea', 'hello', 'binary'],
  ['blob', '0x0', 'binary'],
  ['binary(1)', '0x00ff', 'tooLong'],
]);

table('arrays', [
  ['text[]', json('["a","b\\"c",null]'), text('{"a","b\\"c",NULL}')],
  ['text[]', json('["NULL","",",","{}","a\\\\b"]'), text('{"NULL","",",","{}","a\\\\b"}')],
  ['numeric[]', json('[9007199254740993, -1.5]'), text('{9007199254740993,-1.5}')],
  ['integer[]', json('[[1,2],[3,4]]'), text('{{1,2},{3,4}}')],
  ['boolean[]', json('[true, false]'), text('{true,false}')],
  ['text[]', json('[]'), text('{}')],
  ['text[]', '{a,b}', text('{a,b}')],
  ['text[]', '["a","b\\"c",null]', text('{"a","b\\"c",NULL}')],
  ['bigint[]', ' [9007199254740993] ', text('{9007199254740993}')],
  ['bigint[]', json('[9007199254740993]'), text('{9007199254740993}')],
  ['text[]', '[oops', 'array'],
  ['text[]', '[{"a":1}]', 'array'],
  ['text[]', 'a,b', 'array'],
  ['text[]', json('[{"a":1}]'), 'array'],
  ['jsonb[]', json('{"a":1}'), 'array'],
  ['text[]', true, 'array'],
  ['timestamp without time zone[]', json('["2026-01-31T10:00:00-03:00"]'), 'timeZone'],
  [
    'timestamp(3) without time zone[]',
    json('["2026-01-31 10:00:00.000Z",null]'),
    text('{"2026-01-31T10:00:00.000",NULL}'),
  ],
  ['integer[]', json('[1,2.5]'), 'wholeNumber'],
  ['integer[]', '[[1],[2147483648]]', 'outOfRange'],
  ['integer[]', json('[""]'), 'wholeNumber'],
  ['numeric(10,2)[]', json('[1e2,"1.005"]'), 'tooPrecise'],
  ['numeric(10,2)[]', json('[1e2]'), text('{100}')],
  ['character varying(3)[]', json('["abcd"]'), 'tooLong'],
  ['boolean[]', json('["yes",0,null]'), text('{true,false,NULL}')],
  ['bytea[]', json('["0x00ff"]'), text('{"\\\\x00ff"}')],
  ['bit(1)[]', json('[true,"no"]'), text('{1,0}')],
  [
    'jsonb[]',
    json('["a",9007199254740993,true,null,"[1]"]'),
    text('{"\\"a\\"","9007199254740993","true",NULL,"[1]"}'),
  ],
  ['timestamp without time zone[]', '{2026-01-31T10:00:00-03:00}', text('{2026-01-31T10:00:00-03:00}')],
]);

table('enums, nested values and unknown types', [
  ["enum('a','b')", 'a', text('a')],
  ["enum('a','b')", 'c', 'enum'],
  ['integer', json('[1]'), 'nested'],
  ['date', json('{}'), 'nested'],
  ['point', '(1,2)', text('(1,2)')],
  ['time with time zone', '10:00+00', text('10:00+00')],
]);

describe('enum values listed on the column', () => {
  test('a value outside the list is an issue', () => {
    expectResult(column('mood', { enumValues: ['a', 'b'] }), 'c', 'enum');
  });
});

table('numbers from a JSON file', [
  ['bigint', num('9007199254740993'), text('9007199254740993')],
  ['numeric(10,2)', num('1e3'), text('1000')],
  ['boolean', num('1'), bool(true)],
  ['text', num('1.10'), text('1.10')],
  ['character varying(3)', num('1234'), 'tooLong'],
  ['date', num('1'), 'date'],
  ['jsonb', num('9007199254740993'), text('9007199254740993')],
  ['text[]', num('1'), 'array'],
]);

describe('json columns in a JSON file', () => {
  const cases: [cell: ImportCell, expected: Expected][] = [
    ['hello', text('"hello"')],
    ['123', text('"123"')],
    ['null', text('"null"')],
    ['{bad', text('"{bad"')],
    [' {"n":9007199254740993}', text(' {"n":9007199254740993}')],
    ['[1]', text('[1]')],
    ['', text('""')],
    [num('123'), text('123')],
    [true, text('true')],
    [json('{"a":1}'), text('{"a":1}')],
    [null, nul],
  ];

  test.each(cases)('jsonb from %j', (cell, expected) => {
    expectResult(column('jsonb'), cell, expected, false, 'json');
  });

  test('empty text is null or the default when empty is null', () => {
    expectResult(column('jsonb'), '', nul, true, 'json');
    const defaulted = column('jsonb', { isNullable: false, defaultValue: "'{}'" });
    expectResult(defaulted, '', fallback, true, 'json');
    expectResult(column('jsonb', { isNullable: false }), '', 'required', true, 'json');
  });

  test('empty text in a CSV file is null', () => {
    expectResult(column('jsonb'), '', nul, false, 'csv');
  });
});

describe('empty and missing values', () => {
  const required = { isNullable: false };
  const defaulted = { isNullable: false, defaultValue: '0' };

  test('empty text is null on a nullable column when asked', () => {
    expectResult(column('text'), '', nul, true);
  });

  test('empty text stays empty otherwise', () => {
    expectResult(column('text'), '', text(''));
  });

  test('empty text stays empty on a NOT NULL text column', () => {
    expectResult(column('text', required), '', text(''), true);
  });

  test('empty is null on an integer column either way', () => {
    expectResult(column('integer'), '', nul);
    expectResult(column('integer'), '  ', nul);
  });

  test('empty on a NOT NULL integer column follows the null rules', () => {
    expectResult(column('integer', required), '', 'required');
    expectResult(column('integer', defaulted), '', fallback);
  });

  test('a missing value takes the default', () => {
    expectResult(column('integer', defaulted), missing, fallback);
  });

  test('a missing value without a default is null or required', () => {
    expectResult(column('integer'), missing, nul);
    expectResult(column('integer', required), missing, 'required');
  });

  test('a missing identity value is left to the database', () => {
    const identity = { isNullable: false, identity: { seed: 1, increment: 1 } };
    expectResult(column('int', identity), missing, fallback);
  });

  test('null on a nullable column with a default stays null', () => {
    expectResult(column('integer', { defaultValue: '0' }), null, nul);
  });

  test('null on a NOT NULL column with a default takes the default', () => {
    expectResult(column('integer', defaulted), null, fallback);
  });

  test('null on a NOT NULL column without a default is required', () => {
    expectResult(column('text', required), null, 'required');
  });
});
