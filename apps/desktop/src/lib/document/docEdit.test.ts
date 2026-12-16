import { describe, expect, test } from 'bun:test';
import type { DocValue } from '@db/shared';
import { translatorFor } from '../../i18n';
import { DocEditError, SCALAR_TYPES, convertScalar, scalarText, scalarTypeOf } from './docEdit';

const str = (v: string): DocValue => ({ t: 'string', v });
const int32 = (v: string): DocValue => ({ t: 'int32', v });
const obj = (...entries: [string, DocValue][]): DocValue => ({ t: 'object', entries });
const oid: DocValue = { t: 'objectId', v: '507f1f77bcf86cd799439011' };

describe('convertScalar', () => {
  test('convertScalar int32 range', () => {
    expect(convertScalar('2147483647', 'int32')).toEqual(int32('2147483647'));
    expect(convertScalar('-2147483648', 'int32')).toEqual(int32('-2147483648'));
    expect(convertScalar(' +42 ', 'int32')).toEqual(int32('42'));
    expect(() => convertScalar('2147483648', 'int32')).toThrow(DocEditError);
    expect(() => convertScalar('1.5', 'int32')).toThrow(DocEditError);
    expect(() => convertScalar('', 'int32')).toThrow(DocEditError);
  });

  test('int64 keeps every digit', () => {
    expect(convertScalar('9223372036854775807', 'int64')).toEqual({ t: 'int64', v: '9223372036854775807' });
    expect(() => convertScalar('9223372036854775808', 'int64')).toThrow(DocEditError);
  });

  test('convertScalar objectId validates hex', () => {
    expect(convertScalar('507F1F77BCF86CD799439011', 'objectId')).toEqual(oid);
    expect(() => convertScalar('507f1f77bcf86cd79943901', 'objectId')).toThrow(DocEditError);
    expect(() => convertScalar('507f1f77bcf86cd79943901z', 'objectId')).toThrow(DocEditError);
  });

  test('date is normalised to UTC milliseconds', () => {
    expect(convertScalar('2024-01-02', 'date')).toEqual({ t: 'date', v: '2024-01-02T00:00:00.000Z' });
    expect(convertScalar('2024-01-02T03:04:05Z', 'date')).toEqual({ t: 'date', v: '2024-01-02T03:04:05.000Z' });
    expect(convertScalar('2024-01-02T03:04:05+01:00', 'date')).toEqual({
      t: 'date',
      v: '2024-01-02T02:04:05.000Z',
    });
    expect(convertScalar('0050-03-04', 'date')).toEqual({ t: 'date', v: '0050-03-04T00:00:00.000Z' });
    expect(convertScalar('0099-12-31T23:59:59Z', 'date')).toEqual({ t: 'date', v: '0099-12-31T23:59:59.000Z' });
    expect(() => convertScalar('2024-13-02', 'date')).toThrow(DocEditError);
    expect(() => convertScalar('2023-02-29', 'date')).toThrow(DocEditError);
    expect(() => convertScalar('yesterday', 'date')).toThrow(DocEditError);
  });

  test('double keeps a decimal point or exponent', () => {
    expect(convertScalar('5', 'double')).toEqual({ t: 'double', v: '5.0' });
    expect(convertScalar('1.25', 'double')).toEqual({ t: 'double', v: '1.25' });
    expect(convertScalar('1e21', 'double')).toEqual({ t: 'double', v: '1e21' });
    expect(convertScalar('-Infinity', 'double')).toEqual({ t: 'double', v: '-Infinity' });
    expect(convertScalar('NaN', 'double')).toEqual({ t: 'double', v: 'NaN' });
    expect(() => convertScalar('1e999', 'double')).toThrow(DocEditError);
    expect(() => convertScalar('abc', 'double')).toThrow(DocEditError);
  });

  test('decimal128 checks the pattern and keeps the text', () => {
    expect(convertScalar('0.10', 'decimal128')).toEqual({ t: 'decimal128', v: '0.10' });
    expect(convertScalar('-1.5E+3', 'decimal128')).toEqual({ t: 'decimal128', v: '-1.5E+3' });
    expect(convertScalar('Infinity', 'decimal128')).toEqual({ t: 'decimal128', v: 'Infinity' });
    expect(() => convertScalar('1.2.3', 'decimal128')).toThrow(DocEditError);
  });

  test('string, bool and null', () => {
    expect(convertScalar(' padded ', 'string')).toEqual(str(' padded '));
    expect(convertScalar('true', 'bool')).toEqual({ t: 'bool', v: true });
    expect(convertScalar('FALSE', 'bool')).toEqual({ t: 'bool', v: false });
    expect(() => convertScalar('yes', 'bool')).toThrow(DocEditError);
    expect(convertScalar('anything', 'null')).toEqual({ t: 'null' });
  });

  test('scalarTypeOf and scalarText round-trip', () => {
    const values: DocValue[] = [
      str('x'),
      int32('1'),
      { t: 'int64', v: '5' },
      { t: 'double', v: '1.5' },
      { t: 'decimal128', v: '0.1' },
      { t: 'bool', v: true },
      { t: 'null' },
      oid,
      { t: 'date', v: '2024-01-02T00:00:00.000Z' },
    ];
    for (const v of values) {
      const type = scalarTypeOf(v);
      expect(type).toBeDefined();
      expect(convertScalar(scalarText(v), type!)).toEqual(v);
    }
    expect(scalarTypeOf({ t: 'binary', subtype: 0, base64: '' })).toBeUndefined();
    expect(scalarTypeOf(obj())).toBeUndefined();
  });
});

describe('DocEditError localized', () => {
  test('keeps the English message and renders the reader locale', () => {
    let caught: unknown;
    try {
      convertScalar('abc', 'int32');
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(DocEditError);
    const error = caught as DocEditError;
    expect(error.message).toBe('Int32 must be a whole number.');
    expect(error.text(translatorFor('pt-BR').t)).toBe('Int32 deve ser um número inteiro.');
    expect(error.text(translatorFor('es').t)).toBe('Int32 debe ser un número entero.');
  });

  test('the range message carries its bounds as text, not grouped numbers', () => {
    const error = (() => {
      try {
        convertScalar('2147483648', 'int32');
      } catch (e) {
        return e as DocEditError;
      }
    })();
    expect(error?.message).toBe('Int32 must be between -2147483648 and 2147483647.');
    expect(error?.text(translatorFor('es').t)).toBe('Int32 debe estar entre -2147483648 y 2147483647.');
  });

  test('type names stay BSON names', () => {
    expect(SCALAR_TYPES.map(({ label }) => label)).toEqual([
      'String',
      'Int32',
      'Int64',
      'Double',
      'Decimal128',
      'Boolean',
      'Null',
      'ObjectId',
      'Date',
    ]);
  });
});
