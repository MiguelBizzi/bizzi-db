import type { StorageRules } from '@db/database';
import type { ImportCell, ImportFormat } from '@db/shared';
import type { ColumnDefinition, DatabaseDialect } from '../../types';
import { moduleFor } from '../dialectQuote';
import { enumValuesFor, hasDefault, isJsonType, isNullable } from '../insertRow';

export type InsertValue =
  | { k: 'default' }
  | { k: 'null' }
  | { k: 'bool'; v: boolean }
  | { k: 'text'; v: string }
  | { k: 'hex'; v: string }
  | { k: 'bits'; v: string };

export type CellIssue =
  | 'required'
  | 'wholeNumber'
  | 'outOfRange'
  | 'number'
  | 'tooPrecise'
  | 'boolean'
  | 'date'
  | 'timeZone'
  | 'uuid'
  | 'json'
  | 'enum'
  | 'tooLong'
  | 'binary'
  | 'array'
  | 'nested';

type Result = { value: InsertValue } | { issue: CellIssue };
type Scalar = string | boolean;

interface ParsedType {
  base: string;
  args: string[];
  unsigned: boolean;
}

const INTEGER_BITS: Record<string, number> = {
  tinyint: 8,
  smallint: 16,
  int2: 16,
  smallserial: 16,
  mediumint: 24,
  int: 32,
  integer: 32,
  int4: 32,
  serial: 32,
  bigint: 64,
  int8: 64,
  bigserial: 64,
};

const EXACT_TYPES = new Set(['numeric', 'decimal', 'money', 'smallmoney']);
const FLOAT_TYPES = new Set(['real', 'float', 'float4', 'float8', 'double', 'double precision']);
const SIZED_TEXT_TYPES = new Set([
  'character varying',
  'character',
  'varchar',
  'char',
  'nvarchar',
  'nchar',
  'bpchar',
]);
const BINARY_TYPES = new Set([
  'bytea',
  'binary',
  'varbinary',
  'image',
  'blob',
  'tinyblob',
  'mediumblob',
  'longblob',
]);
const ZONED_TYPES = new Set(['timestamp with time zone', 'timestamptz', 'datetimeoffset']);
const LOCAL_TYPES = new Set([
  'timestamp without time zone',
  'timestamp',
  'datetime',
  'datetime2',
  'smalldatetime',
]);
const TIME_TYPES = new Set(['time', 'time without time zone']);

const TRUE_WORDS = new Set(['true', 't', 'yes', 'y', '1']);
const FALSE_WORDS = new Set(['false', 'f', 'no', 'n', '0']);

/** Keeps `1e999999999` from expanding into a gigabyte of zeros. */
const MAX_EXPONENT = 1000;

const NUMBER = /^([+-]?)(\d+(?:\.\d*)?|\.\d+)(?:e([+-]?\d+))?$/i;
const DATE_TIME =
  /^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d):(\d\d)(?::(\d\d)(\.\d+)?)?(?: ?(Z|[+-]\d\d(?::?\d\d)?))?)?$/i;
const TIME = /^(\d\d):(\d\d)(?::(\d\d)(\.\d+)?)?$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const JSON_TOKEN = /"(?:\\.|[^"\\])*"|[[\],]|[^[\],"\s]+/g;

const issue = (code: CellIssue): Result => ({ issue: code });
const textValue = (v: string): Result => ({ value: { k: 'text', v } });

function parseType(type: string): ParsedType {
  const lower = type.trim().toLowerCase();
  const match = lower.match(/^([^(]*)(?:\(([^)]*)\))?(.*)$/);
  const words = `${match?.[1] ?? lower} ${match?.[3] ?? ''}`.split(/\s+/).filter(Boolean);
  return {
    base: words.filter((word) => word !== 'unsigned' && word !== 'zerofill').join(' '),
    args: match?.[2]?.split(',').map((arg) => arg.trim()) ?? [],
    unsigned: words.includes('unsigned') || words.includes('zerofill'),
  };
}

/** Length or precision from the type; `max` and an omitted argument mean unlimited. */
function sizeOf({ args }: ParsedType): number {
  const size = Number(args[0]);
  return Number.isInteger(size) ? size : Infinity;
}

function booleanWord(raw: Scalar): boolean | undefined {
  const word = String(raw).trim().toLowerCase();
  if (TRUE_WORDS.has(word)) return true;
  if (FALSE_WORDS.has(word)) return false;
  return undefined;
}

function integerValue(raw: Scalar, type: ParsedType, storage: StorageRules): Result {
  const digits = String(raw).trim();
  const isBoolean = /^(true|false)$/i.test(digits);
  // MySQL has no other boolean type.
  if (isBoolean && type.base === 'tinyint') return { value: { k: 'bool', v: digits.toLowerCase() === 'true' } };
  if (!/^[+-]?\d+$/.test(digits)) return issue('wholeNumber');
  const bits = BigInt(INTEGER_BITS[type.base]);
  const unsigned = type.unsigned || (type.base === 'tinyint' && !storage.signedTinyint);
  const half = 1n << (bits - 1n);
  const min = unsigned ? 0n : -half;
  const max = unsigned ? 2n * half - 1n : half - 1n;
  const value = BigInt(digits);
  return value < min || value > max ? issue('outOfRange') : textValue(digits);
}

function expandExponent(sign: string, mantissa: string, exponent: number): string {
  const [whole, fraction = ''] = mantissa.split('.');
  const digits = whole + fraction;
  const point = whole.length + exponent;
  const padded = '0'.repeat(Math.max(0, 1 - point)) + digits;
  const split = Math.max(1, point);
  const integer = padded.slice(0, split).padEnd(split, '0').replace(/^0+(?=\d)/, '');
  const decimals = padded.slice(split);
  return (sign === '-' ? '-' : '') + integer + (decimals ? `.${decimals}` : '');
}

/** A negative scale (PostgreSQL 15+) also rounds the last integer digits. */
function hasDigitsPast(integer: string, fraction: string, scale: number): boolean {
  const decimals = fraction.replace(/0+$/, '');
  if (scale >= 0) return decimals.length > scale;
  return decimals !== '' || /[1-9]/.test(integer.slice(scale));
}

function exactValue(raw: Scalar, type: ParsedType, storage: StorageRules): Result {
  const match = typeof raw === 'string' ? raw.trim().match(NUMBER) : null;
  if (!match) return issue('number');
  const [written, sign, mantissa, exponent] = match;
  let plain = written;
  if (exponent !== undefined) {
    if (Math.abs(Number(exponent)) > MAX_EXPONENT) return issue('outOfRange');
    plain = expandExponent(sign, mantissa, Number(exponent));
  }
  if (type.unsigned && sign === '-' && /[1-9]/.test(plain)) return issue('outOfRange');
  const [whole, fraction = ''] = plain.replace(/^[+-]/, '').split('.');
  const integer = whole.replace(/^0+/, '');
  const money = type.base === 'money' || type.base === 'smallmoney';
  const scale = money ? storage.moneyScale : Number(type.args[1] ?? 0);
  if (integer.length > Math.max(0, sizeOf(type) - scale)) return issue('outOfRange');
  // The database would round these away without a word.
  const limited = money || type.args.length > 0;
  return limited && hasDigitsPast(integer, fraction, scale)
    ? issue('tooPrecise')
    : textValue(plain);
}

/** The digits that carry the value: no sign, point, exponent or outer zeros. */
export const significantDigits = (number: string) =>
  number
    .replace(/[eE].*$/, '')
    .replace(/[-+.]/g, '')
    .replace(/^0+/, '')
    .replace(/0+$/, '');

function isWholeNumber(number: string): boolean {
  const [mantissa, exponent = '0'] = number.toLowerCase().split('e');
  const [integer, fraction = ''] = mantissa.split('.');
  const decimals = fraction.replace(/0+$/, '').length;
  const zeros = decimals > 0 ? 0 : integer.length - integer.replace(/0+$/, '').length;
  return Number(exponent) + zeros - decimals >= 0;
}

/** `toPrecision` accepts no more. */
const MAX_PRECISION = 100;

/**
 * Whether a float would store another whole number than `number`, or 0 for one that is not 0.
 * Extra decimal digits are rounded by any float, so they do not count.
 */
export function floatChangesNumber(number: string, bits: 32 | 64): boolean {
  const digits = significantDigits(number);
  if (digits === '') return false;
  const stored = bits === 32 ? Math.fround(Number(number)) : Number(number);
  if (stored === 0) return true;
  if (!isWholeNumber(number)) return false;
  if (digits.length > MAX_PRECISION) return true;
  return significantDigits(stored.toPrecision(digits.length)) !== digits;
}

/** Significant digits before the decimal point; none for an exponent only 0 can have in a float. */
function wholeDigits(number: string): number {
  const [, sign, mantissa, exponent = '0'] = number.match(NUMBER) ?? ['', '', '0'];
  if (Math.abs(Number(exponent)) > MAX_EXPONENT) return 0;
  return significantDigits(expandExponent(sign, mantissa, Number(exponent)).split('.')[0]).length;
}

function floatBits({ base, args }: ParsedType, storage: StorageRules): 32 | 64 {
  if (base === 'real' || base === 'float4') return 32;
  if (base !== 'float') return 64;
  if (args.length === 0) return storage.bareFloatBits;
  // MySQL's `float(M,D)` is 32-bit whatever its numbers are.
  return args.length > 1 || Number(args[0]) <= 24 ? 32 : 64;
}

function floatValue(raw: Scalar, type: ParsedType, storage: StorageRules): Result {
  if (typeof raw !== 'string') return issue('number');
  const written = raw.trim();
  if (type.unsigned && written.startsWith('-')) return issue('outOfRange');
  if (written === 'NaN' || written === 'Infinity' || written === '-Infinity') return textValue(written);
  if (!NUMBER.test(written)) return issue('number');
  const bits = floatBits(type, storage);
  const value = Number(written);
  if (!Number.isFinite(bits === 32 ? Math.fround(value) : value)) return issue('outOfRange');
  if (floatChangesNumber(written, bits)) return issue('tooPrecise');
  const kept = bits === 32 ? (storage.floatDigits ?? Infinity) : Infinity;
  return wholeDigits(written) > kept ? issue('tooPrecise') : textValue(written);
}

function bitStringValue(raw: Scalar, type: ParsedType): Result {
  const length = sizeOf(type);
  const word = type.base === 'bit' && length === 1 ? booleanWord(raw) : undefined;
  const digits = word === undefined ? String(raw).trim() : word ? '1' : '0';
  if (!/^[01]+$/.test(digits)) return issue('binary');
  return digits.length > length ? issue('tooLong') : { value: { k: 'bits', v: digits } };
}

function isCalendarDate(year: number, month: number, day: number): boolean {
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return year > 0 && day > 0 && day <= (days[month - 1] ?? 0);
}

function isClock(hours: string, minutes: string, seconds: string): boolean {
  return Number(hours) < 24 && Number(minutes) < 60 && Number(seconds) < 60;
}

function isOffset(offset: string, base: string): boolean {
  if (offset.toUpperCase() === 'Z') return true;
  // SQL Server reads only `±HH:MM`; PostgreSQL also writes `+00` and `+0000`.
  const sqlServer = base === 'datetimeoffset';
  if (sqlServer && !/^.\d\d:\d\d$/.test(offset)) return false;
  return Number(offset.slice(1, 3)) <= (sqlServer ? 14 : 15) && Number(offset.slice(3).slice(-2)) < 60;
}

const secondDigits = ({ base, args }: ParsedType, storage: StorageRules) =>
  base === 'smalldatetime' ? 0 : args.length > 0 ? Number(args[0]) : storage.secondDigits;

/** The fraction, point included, that a column with `digits` of them stores; `null` when it would be rounded. */
function keptFraction(fraction: string, digits: number): string | null {
  if (/[1-9]/.test(fraction.slice(digits + 1))) return null;
  return digits === 0 ? '' : fraction.slice(0, digits + 1);
}

function temporalValue(raw: Scalar, type: ParsedType, storage: StorageRules): Result {
  const { base } = type;
  const written = String(raw).trim();
  const match = written.match(DATE_TIME);
  if (!match) return issue('date');
  const [, year, month, day, hours, minutes, seconds = '00', fraction = '', offset] = match;
  if (!isCalendarDate(Number(year), Number(month), Number(day))) return issue('date');
  if (hours !== undefined && !isClock(hours, minutes, seconds)) return issue('date');

  if (ZONED_TYPES.has(base)) {
    if (offset !== undefined && !isOffset(offset, base)) return issue('date');
    const kept = keptFraction(fraction, secondDigits(type, storage));
    if (kept === null) return issue('tooPrecise');
    const cut = fraction === '' ? written : written.replace(fraction, kept);
    if (base !== 'datetimeoffset') return textValue(cut);
    // SQL Server rejects a lowercase `t` or `z`, and a `T` form without seconds.
    return textValue(cut.toUpperCase().replace(/(T\d\d:\d\d)(?!:)/, '$1:00'));
  }

  const date = `${year}-${month}-${day}`;
  const utcOrNone = offset === undefined || offset.toUpperCase() === 'Z';
  if (base === 'date') {
    const midnight =
      hours === undefined || /^0*$/.test(hours + minutes + seconds + fraction.slice(1));
    return midnight && utcOrNone ? textValue(date) : issue('date');
  }
  if (!utcOrNone) return issue('timeZone');
  const coarse = base === 'datetime' && storage.coarseDatetime;
  const kept = coarse ? fraction.slice(0, 4) : keptFraction(fraction, secondDigits(type, storage));
  // `smalldatetime` rounds to the minute.
  if (kept === null || (base === 'smalldatetime' && seconds !== '00')) return issue('tooPrecise');
  return textValue(`${date}T${hours ?? '00'}:${minutes ?? '00'}:${seconds}${kept}`);
}

function timeValue(raw: Scalar, type: ParsedType, storage: StorageRules): Result {
  const written = String(raw).trim();
  const match = written.match(TIME);
  if (!match || !isClock(match[1], match[2], match[3] ?? '00')) return issue('date');
  const fraction = match[4] ?? '';
  const kept = keptFraction(fraction, secondDigits(type, storage));
  if (kept === null) return issue('tooPrecise');
  return textValue(fraction === '' ? written : written.replace(fraction, kept));
}

function binaryValue(raw: Scalar, type: ParsedType): Result {
  const match = String(raw)
    .trim()
    .match(/^(?:\\x|0x)((?:[0-9a-f]{2})*)$/i);
  if (!match) return issue('binary');
  return match[1].length / 2 > sizeOf(type)
    ? issue('tooLong')
    : { value: { k: 'hex', v: match[1] } };
}

export function isValidJson(source: string): boolean {
  try {
    JSON.parse(source);
    return true;
  } catch {
    return false;
  }
}

/** How a column reads a value, or `null` for a type that takes text, where empty is a real value. */
function converterFor(column: ColumnDefinition, dialect: DatabaseDialect): ((raw: Scalar) => Result) | null {
  const { storage } = moduleFor(dialect);
  const type = parseType(column.type);
  const { base } = type;
  if (Object.hasOwn(INTEGER_BITS, base)) return (raw) => integerValue(raw, type, storage);
  if (EXACT_TYPES.has(base)) return (raw) => exactValue(raw, type, storage);
  if (FLOAT_TYPES.has(base)) return (raw) => floatValue(raw, type, storage);
  if (base === 'boolean' || base === 'bool' || (base === 'bit' && type.args.length === 0)) {
    return (raw) => {
      const v = booleanWord(raw);
      return v === undefined ? issue('boolean') : { value: { k: 'bool', v } };
    };
  }
  if (base === 'bit' || base === 'bit varying' || base === 'varbit') {
    return (raw) => bitStringValue(raw, type);
  }
  if (base === 'date' || ZONED_TYPES.has(base) || LOCAL_TYPES.has(base)) {
    return (raw) => temporalValue(raw, type, storage);
  }
  if (TIME_TYPES.has(base)) return (raw) => timeValue(raw, type, storage);
  if (BINARY_TYPES.has(base)) return (raw) => binaryValue(raw, type);
  if (base === 'uuid' || base === 'uniqueidentifier') {
    return (raw) => {
      const written = String(raw).trim();
      return UUID.test(written) ? textValue(written) : issue('uuid');
    };
  }
  return null;
}

function isBlank(raw: Scalar): boolean {
  return String(raw).trim() === '';
}

/** The type reads the text rather than storing it, so blank means no value. */
function readsValue(column: ColumnDefinition, dialect: DatabaseDialect): boolean {
  return enumValuesFor(column).length > 0 || converterFor(column, dialect) !== null;
}

function scalarValue(raw: Scalar, column: ColumnDefinition, dialect: DatabaseDialect): Result {
  const enums = enumValuesFor(column);
  if (enums.length > 0) {
    return enums.includes(String(raw)) ? textValue(String(raw)) : issue('enum');
  }
  const convert = converterFor(column, dialect);
  if (convert) return convert(raw);
  const type = parseType(column.type);
  if (SIZED_TEXT_TYPES.has(type.base) && [...String(raw)].length > sizeOf(type)) {
    return issue('tooLong');
  }
  return textValue(String(raw));
}

/** Exports often store JSON as a string; an object or array written that way is meant as one. */
function jsonFromString(source: string): string {
  return /^\s*[[{]/.test(source) && isValidJson(source) ? source : JSON.stringify(source);
}

const quoteElement = (element: string) => `"${element.replace(/[\\"]/g, '\\$&')}"`;

function arrayElement(
  token: string,
  element: ColumnDefinition,
  dialect: DatabaseDialect
): { literal: string } | { issue: CellIssue } {
  if (token === 'null') return { literal: 'NULL' };
  const quoted = token.startsWith('"');
  const raw: Scalar = quoted
    ? (JSON.parse(token) as string)
    : token === 'true' || token === 'false'
      ? token === 'true'
      : token;
  if (isJsonType(element.type)) {
    return { literal: quoteElement(quoted ? jsonFromString(String(raw)) : token) };
  }
  const result = scalarValue(raw, element, dialect);
  if ('issue' in result) return result;
  const { value } = result;
  switch (value.k) {
    case 'bool':
      return { literal: String(value.v) };
    case 'hex':
      return { literal: quoteElement(`\\x${value.v}`) };
    case 'text':
      return { literal: quoted ? quoteElement(value.v) : value.v };
    case 'bits':
      return { literal: value.v };
    default:
      return { issue: 'array' };
  }
}

/** Rewrites token by token because `JSON.parse` would round large numbers. */
function arrayValue(source: string, column: ColumnDefinition, dialect: DatabaseDialect): Result {
  if (!isValidJson(source) || !source.trimStart().startsWith('[')) return issue('array');
  const tokens = source.match(JSON_TOKEN) ?? [];
  if (tokens.some((token) => token.startsWith('{'))) return issue('array');
  const element = { ...column, type: column.type.trim().slice(0, -2) };
  let literal = '';
  for (const token of tokens) {
    if (token === '[') literal += '{';
    else if (token === ']') literal += '}';
    else if (token === ',') literal += ',';
    else {
      const converted = arrayElement(token, element, dialect);
      if ('issue' in converted) return converted;
      literal += converted.literal;
    }
  }
  return textValue(literal);
}

function absentValue(column: ColumnDefinition, explicitNull: boolean): Result {
  const fallback = hasDefault(column) || column.identity != null;
  if (!explicitNull && fallback) return { value: { k: 'default' } };
  if (isNullable(column)) return { value: { k: 'null' } };
  return fallback ? { value: { k: 'default' } } : issue('required');
}

export function convertCell(
  cell: ImportCell,
  column: ColumnDefinition,
  options: { dialect: DatabaseDialect; emptyAsNull: boolean; format: ImportFormat }
): Result {
  const { dialect } = options;
  if (cell === null) return absentValue(column, true);
  if (typeof cell === 'object' && 'missing' in cell) return absentValue(column, false);
  const nested = typeof cell === 'object' && 'json' in cell;
  const raw: Scalar = typeof cell !== 'object' ? cell : 'number' in cell ? cell.number : cell.json;
  const emptyIsNull = options.emptyAsNull && isNullable(column);
  if (raw === '' && emptyIsNull) return { value: { k: 'null' } };

  if (column.type.trim().endsWith('[]')) {
    if (typeof raw === 'boolean') return issue('array');
    if (nested) return arrayValue(raw, column, dialect);
    if (isBlank(raw)) return absentValue(column, true);
    // `{…}` is already an array literal; CSV exports also write arrays as JSON.
    return raw.trim().startsWith('{') ? textValue(raw) : arrayValue(raw.trim(), column, dialect);
  }
  if (isJsonType(column.type)) {
    const source = String(raw);
    if (options.format === 'json' && typeof cell === 'string') {
      if (source === '' && options.emptyAsNull) return absentValue(column, true);
      return textValue(jsonFromString(source));
    }
    if (isBlank(source)) return absentValue(column, true);
    return isValidJson(source) ? textValue(source) : issue('json');
  }
  if (readsValue(column, dialect)) {
    if (nested) return issue('nested');
    const listed = enumValuesFor(column).includes(String(raw));
    if (isBlank(raw) && !listed) return absentValue(column, true);
  }
  return scalarValue(raw, column, dialect);
}
