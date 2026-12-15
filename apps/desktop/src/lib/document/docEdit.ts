import type { DocValue } from '@db/shared';
import { MessageError } from '../messageError';

/** A value conversion or document edit the user asked for that cannot be applied; the UI shows `text(t)`. */
export class DocEditError extends MessageError {
  constructor(...args: ConstructorParameters<typeof MessageError>) {
    super(...args);
    this.name = 'DocEditError';
  }
}

export type ScalarType =
  | 'string'
  | 'int32'
  | 'int64'
  | 'double'
  | 'decimal128'
  | 'bool'
  | 'null'
  | 'objectId'
  | 'date';

// BSON type names are shown as MongoDB spells them in every language.
const SCALAR_TYPE_NAMES: Record<ScalarType, string> = {
  string: 'String',
  int32: 'Int32',
  int64: 'Int64',
  double: 'Double',
  decimal128: 'Decimal128',
  bool: 'Boolean',
  null: 'Null',
  objectId: 'ObjectId',
  date: 'Date',
};

export const SCALAR_TYPES: { type: ScalarType; label: string }[] = (
  Object.entries(SCALAR_TYPE_NAMES) as [ScalarType, string][]
).map(([type, label]) => ({ type, label }));

export function scalarTypeOf(v: DocValue): ScalarType | undefined {
  return SCALAR_TYPES.some(({ type }) => type === v.t) ? (v.t as ScalarType) : undefined;
}

/** The text a cell editor starts with; `convertScalar` reads it back to the same value. */
export function scalarText(v: DocValue): string {
  switch (v.t) {
    case 'bool':
      return v.v ? 'true' : 'false';
    case 'null':
      return '';
    case 'string':
    case 'int32':
    case 'int64':
    case 'double':
    case 'decimal128':
    case 'objectId':
    case 'date':
      return v.v;
    default:
      return '';
  }
}

const INTEGER = /^[+-]?\d+$/;
const DECIMAL = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
const SPECIAL_NUMBERS = new Set(['NaN', 'Infinity', '-Infinity']);
const OBJECT_ID = /^[0-9a-f]{24}$/i;
const ISO_DATE =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|[+-]\d{2}:?\d{2})?)?$/i;

function integer(text: string, min: bigint, max: bigint, label: string): string {
  const trimmed = text.trim();
  if (!INTEGER.test(trimmed)) throw new DocEditError('document.edit.wholeNumber', { label });
  const n = BigInt(trimmed);
  if (n < min || n > max) {
    throw new DocEditError('document.edit.range', { label, min: String(min), max: String(max) });
  }
  return n.toString();
}

/**
 * Rust's `{:?}` text for an f64, which the server sends: shortest round-trip digits, always with a
 * `.` or an exponent so the value reads back as a Double, and exponent form outside 1e-4..1e16.
 */
function doubleText(x: number): string {
  if (x === 0) return Object.is(x, -0) ? '-0.0' : '0.0';
  const sign = x < 0 ? '-' : '';
  const [mantissa, expText] = Math.abs(x).toExponential().split('e');
  const digits = mantissa.replace('.', '');
  const exp = Number(expText);
  if (exp < -4 || exp >= 16) {
    return `${sign}${digits[0]}${digits.length > 1 ? '.' + digits.slice(1) : ''}e${exp}`;
  }
  if (exp < 0) return `${sign}0.${'0'.repeat(-exp - 1)}${digits}`;
  const whole = digits.slice(0, exp + 1).padEnd(exp + 1, '0');
  return `${sign}${whole}.${digits.slice(exp + 1) || '0'}`;
}

function dateText(text: string): string {
  const match = ISO_DATE.exec(text.trim());
  const invalid = () => new DocEditError('document.edit.date');
  if (!match) throw invalid();
  const [, y, mo, d, h = '0', mi = '0', s = '0', frac = '', zone = 'Z'] = match;
  const parts = [y, mo, d, h, mi, s].map(Number);
  const ms = Number(frac.slice(0, 3).padEnd(3, '0'));
  // `Date.UTC` reads years 0–99 as 1900–1999; `setUTCFullYear` takes the year as given.
  const check = new Date(0);
  check.setUTCFullYear(parts[0], parts[1] - 1, parts[2]);
  check.setUTCHours(parts[3], parts[4], parts[5], ms);
  const local = check.getTime();
  if (
    check.getUTCFullYear() !== parts[0] ||
    check.getUTCMonth() !== parts[1] - 1 ||
    check.getUTCDate() !== parts[2] ||
    parts[3] > 23 ||
    parts[4] > 59 ||
    parts[5] > 59
  ) {
    throw invalid();
  }
  let offsetMinutes = 0;
  if (zone.toUpperCase() !== 'Z') {
    const digits = zone.slice(1).replace(':', '');
    offsetMinutes = (zone[0] === '-' ? -1 : 1) * (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2)));
  }
  return new Date(local - offsetMinutes * 60_000).toISOString();
}

export function convertScalar(text: string, type: ScalarType): DocValue {
  const trimmed = text.trim();
  switch (type) {
    case 'string':
      return { t: 'string', v: text };
    case 'int32':
      return { t: 'int32', v: integer(text, -2147483648n, 2147483647n, 'Int32') };
    case 'int64':
      return { t: 'int64', v: integer(text, -9223372036854775808n, 9223372036854775807n, 'Int64') };
    case 'double': {
      if (SPECIAL_NUMBERS.has(trimmed)) return { t: 'double', v: trimmed };
      const x = DECIMAL.test(trimmed) ? Number(trimmed) : NaN;
      if (!Number.isFinite(x)) throw new DocEditError('document.edit.double');
      return { t: 'double', v: doubleText(x) };
    }
    case 'decimal128':
      if (!SPECIAL_NUMBERS.has(trimmed) && !DECIMAL.test(trimmed)) {
        throw new DocEditError('document.edit.decimal');
      }
      return { t: 'decimal128', v: trimmed };
    case 'bool': {
      const lower = trimmed.toLowerCase();
      if (lower !== 'true' && lower !== 'false') throw new DocEditError('document.edit.bool');
      return { t: 'bool', v: lower === 'true' };
    }
    case 'null':
      return { t: 'null' };
    case 'objectId':
      if (!OBJECT_ID.test(trimmed)) throw new DocEditError('document.edit.objectId');
      return { t: 'objectId', v: trimmed.toLowerCase() };
    case 'date':
      return { t: 'date', v: dateText(text) };
  }
}
