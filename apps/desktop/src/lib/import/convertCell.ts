import type { ImportCell } from '@db/shared';
import type { ColumnDefinition } from '../../types';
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

/** SQL Server rejects a longer fraction of a second; no supported engine stores more. */
const MAX_FRACTION_DIGITS = 7;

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

function isArrayType(type: string): boolean {
  const t = type.trim();
  return t.endsWith('[]') || t.startsWith('_');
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

function integerValue(raw: Scalar, type: ParsedType): Result {
  if (typeof raw === 'boolean') {
    return type.base === 'tinyint' ? { value: { k: 'bool', v: raw } } : issue('wholeNumber');
  }
  const digits = raw.trim();
  if (!/^[+-]?\d+$/.test(digits)) return issue('wholeNumber');
  const bits = BigInt(INTEGER_BITS[type.base]);
  const half = 1n << (bits - 1n);
  let min = -half;
  let max = half - 1n;
  if (type.unsigned) {
    min = 0n;
    max = (1n << bits) - 1n;
  } else if (type.base === 'tinyint') {
    // Signed on MySQL, unsigned on SQL Server, and both spell it `tinyint`.
    max = (1n << bits) - 1n;
  }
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

function exactValue(raw: Scalar, type: ParsedType): Result {
  const match = typeof raw === 'string' ? raw.trim().match(NUMBER) : null;
  if (!match) return issue('number');
  const [written, sign, mantissa, exponent] = match;
  let plain = written;
  if (exponent !== undefined) {
    if (Math.abs(Number(exponent)) > MAX_EXPONENT) return issue('outOfRange');
    plain = expandExponent(sign, mantissa, Number(exponent));
  }
  if (type.unsigned && sign === '-' && /[1-9]/.test(plain)) return issue('outOfRange');
  const integerDigits = plain.split('.')[0].replace(/^[+-]?0*/, '').length;
  const scale = Number(type.args[1] ?? 0);
  return integerDigits > sizeOf(type) - scale ? issue('outOfRange') : textValue(plain);
}

function floatValue(raw: Scalar, type: ParsedType): Result {
  if (typeof raw !== 'string') return issue('number');
  const written = raw.trim();
  const special = written === 'NaN' || written === 'Infinity' || written === '-Infinity';
  if (!special) {
    if (!NUMBER.test(written)) return issue('number');
    if (!Number.isFinite(Number(written))) return issue('outOfRange');
  }
  return type.unsigned && written.startsWith('-') ? issue('outOfRange') : textValue(written);
}

function bitStringValue(raw: Scalar, type: ParsedType): Result {
  const length = sizeOf(type);
  const digits = typeof raw === 'boolean' && length === 1 ? (raw ? '1' : '0') : String(raw).trim();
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

function temporalValue(raw: Scalar, { base, args }: ParsedType): Result {
  const written = String(raw).trim();
  const match = written.match(DATE_TIME);
  if (!match) return issue('date');
  const [, year, month, day, hours, minutes, seconds = '00', fraction = '', offset] = match;
  if (!isCalendarDate(Number(year), Number(month), Number(day))) return issue('date');
  if (hours !== undefined && !isClock(hours, minutes, seconds)) return issue('date');

  if (ZONED_TYPES.has(base)) {
    if (offset !== undefined && !isOffset(offset, base)) return issue('date');
    const cut = written.replace(/(\.\d{7})\d+/, '$1');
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
  // Bare `datetime` may be SQL Server's, which rejects more than milliseconds; `datetime(6)` is MySQL.
  const milliseconds = base === 'smalldatetime' || (base === 'datetime' && args.length === 0);
  const digits = milliseconds ? 3 : MAX_FRACTION_DIGITS;
  return textValue(
    `${date}T${hours ?? '00'}:${minutes ?? '00'}:${seconds}${fraction.slice(0, digits + 1)}`
  );
}

function timeValue(raw: Scalar): Result {
  const written = String(raw).trim();
  const match = written.match(TIME);
  if (!match || !isClock(match[1], match[2], match[3] ?? '00')) return issue('date');
  return textValue(written.replace(/(\.\d{7})\d+/, '$1'));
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

function isValidJson(source: string): boolean {
  try {
    JSON.parse(source);
    return true;
  } catch {
    return false;
  }
}

function arrayElement(token: string): string {
  if (token === '[') return '{';
  if (token === ']') return '}';
  if (token === 'null') return 'NULL';
  if (!token.startsWith('"')) return token;
  return `"${(JSON.parse(token) as string).replace(/[\\"]/g, '\\$&')}"`;
}

/** Rewrites token by token because `JSON.parse` would round large numbers. */
function arrayValue(source: string): Result {
  if (!isValidJson(source) || !source.trimStart().startsWith('[')) return issue('array');
  const tokens = source.match(JSON_TOKEN) ?? [];
  if (tokens.some((token) => token.startsWith('{'))) return issue('array');
  return textValue(tokens.map(arrayElement).join(''));
}

/** How a column reads a value, or `null` for a type that takes text, where empty is a real value. */
function converterFor(column: ColumnDefinition): ((raw: Scalar) => Result) | null {
  const type = parseType(column.type);
  const { base } = type;
  if (Object.hasOwn(INTEGER_BITS, base)) return (raw) => integerValue(raw, type);
  if (EXACT_TYPES.has(base)) return (raw) => exactValue(raw, type);
  if (FLOAT_TYPES.has(base)) return (raw) => floatValue(raw, type);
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
    return (raw) => temporalValue(raw, type);
  }
  if (TIME_TYPES.has(base)) return timeValue;
  if (BINARY_TYPES.has(base)) return (raw) => binaryValue(raw, type);
  if (base === 'uuid' || base === 'uniqueidentifier') {
    return (raw) => {
      const written = String(raw).trim();
      return UUID.test(written) ? textValue(written) : issue('uuid');
    };
  }
  return null;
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
  options: { emptyAsNull: boolean }
): Result {
  if (cell === null) return absentValue(column, true);
  if (typeof cell === 'object' && 'missing' in cell) return absentValue(column, false);
  const nested = typeof cell === 'object';
  const raw: Scalar = nested ? cell.json : cell;
  const emptyIsNull = options.emptyAsNull && isNullable(column);
  if (raw === '' && emptyIsNull) return { value: { k: 'null' } };

  if (isArrayType(column.type)) {
    if (typeof raw === 'boolean') return issue('array');
    if (nested) return arrayValue(raw);
    const written = raw.trim();
    if (written === '') return absentValue(column, true);
    // `{…}` is already an array literal; CSV exports also write arrays as JSON.
    return written.startsWith('{') ? textValue(raw) : arrayValue(written);
  }
  if (isJsonType(column.type)) {
    const source = String(raw);
    if (source.trim() === '') return absentValue(column, true);
    return isValidJson(source) ? textValue(source) : issue('json');
  }
  const enums = enumValuesFor(column);
  if (enums.length > 0) {
    if (nested) return issue('nested');
    if (enums.includes(String(raw))) return textValue(String(raw));
    return raw === '' ? absentValue(column, true) : issue('enum');
  }

  const convert = converterFor(column);
  if (convert) {
    if (nested) return issue('nested');
    return String(raw).trim() === '' ? absentValue(column, true) : convert(raw);
  }

  const type = parseType(column.type);
  if (SIZED_TEXT_TYPES.has(type.base) && [...String(raw)].length > sizeOf(type)) {
    return issue('tooLong');
  }
  return textValue(String(raw));
}
