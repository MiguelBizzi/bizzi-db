import { describe, expect, test } from 'bun:test';
import type { ImportCell } from '@db/shared';
import { translatorFor } from '../../i18n';
import { DocEditError } from '../document/docEdit';
import { csvRowDocument, defaultFields, fieldPathIssue, type DocumentField, type FieldType } from './documentRows';

const field = (path: string, type: FieldType = 'auto', source = 0): DocumentField => ({ source, path, type });
const fieldsOf = (...paths: string[]) => paths.map((path, source) => field(path, 'auto', source));

function read(cells: ImportCell[], fields: DocumentField[], emptyAsNull = true): unknown {
  return JSON.parse(csvRowDocument(cells, fields, { emptyAsNull }));
}

const auto = (text: string, path = 'a') => (read([text], [field(path)], false) as Record<string, unknown>)[path];

function refusal(run: () => unknown): DocEditError {
  try {
    run();
  } catch (error) {
    if (error instanceof DocEditError) return error;
    throw error;
  }
  throw new Error('nothing was refused');
}

describe('auto', () => {
  test('reads numbers, booleans and text', () => {
    const text = csvRowDocument(
      ['42', '9007199254740993', '1.5', 'true', '2026-01-31'],
      fieldsOf('a', 'b', 'c', 'd', 'e'),
      { emptyAsNull: true }
    );
    expect(text).toBe(
      '{\n  "a": 42,\n  "b": {"$numberLong": "9007199254740993"},\n  "c": 1.5,\n  "d": true,\n  "e": "2026-01-31"\n}'
    );
  });

  test('leading zeros stay text', () => {
    expect(auto('007')).toBe('007');
    expect(auto('-01.5')).toBe('-01.5');
  });

  test('integers take the smallest type that holds them, and text past 64 bits', () => {
    expect(auto('-2147483648')).toBe(-2147483648);
    expect(auto('2147483648')).toEqual({ $numberLong: '2147483648' });
    expect(auto('-9223372036854775808')).toEqual({ $numberLong: '-9223372036854775808' });
    expect(auto('9223372036854775808')).toBe('9223372036854775808');
  });

  test('a decimal a double would round stays text', () => {
    for (const text of ['0.1234567890123456789', '9007199254740993.0', '1e-400', '1e400']) {
      expect(auto(text)).toBe(text);
    }
    expect(auto('0.30000000000000004')).toBe(0.30000000000000004);
    expect(auto('1.50')).toBe(1.5);
    expect(auto('0.0')).toBe(0);
    expect(auto('-2.5e3')).toBe(-2500);
  });

  test('a whole double keeps its point, so it does not read back as an integer', () => {
    expect(csvRowDocument(['12.0'], [field('a')], { emptyAsNull: true })).toBe('{\n  "a": 12.0\n}');
  });

  test('anything not written as a plain number stays text', () => {
    for (const text of ['+5', '0x10', 'NaN', 'Infinity', ' 42 ', '1.', '.5', '-0', '-', 'True', '1,5', '']) {
      expect(auto(text)).toBe(text);
    }
  });

  test('only _id reads 24 hexadecimal characters as an ObjectId, and nothing else as a number', () => {
    const hex = '507F1f77bcf86cd799439011';
    expect(auto(hex, '_id')).toEqual({ $oid: hex.toLowerCase() });
    expect(auto(hex)).toBe(hex);
    expect(auto('42', '_id')).toBe('42');
  });
});

describe('fields with a type', () => {
  test('a known field uses its type', () => {
    const fields = defaultFields(
      ['_id', 'born', 'tags', 'zip', 'mixed', 'new'],
      [
        { name: '_id', type: 'objectId' },
        { name: 'born', type: 'date' },
        { name: 'tags', type: 'array' },
        { name: 'zip', type: 'string' },
        { name: 'mixed', type: 'mixed' },
      ]
    );
    expect(fields.map(({ source, path, type }) => [source, path, type])).toEqual([
      [0, '_id', 'objectId'],
      [1, 'born', 'date'],
      [2, 'tags', 'ejson'],
      [3, 'zip', 'string'],
      [4, 'mixed', 'auto'],
      [5, 'new', 'auto'],
    ]);
    expect(read(['507f1f77bcf86cd799439011', '2026-01-31', '[1, "x"]', '42', '7', 'n'], fields)).toEqual({
      _id: { $oid: '507f1f77bcf86cd799439011' },
      born: { $date: '2026-01-31T00:00:00.000Z' },
      tags: [1, 'x'],
      zip: '42',
      mixed: 7,
      new: 'n',
    });
  });

  test('a known _id follows its type', () => {
    expect(read(['42'], [field('_id', 'int32')])).toEqual({ _id: 42 });
  });

  test('a value that does not fit is refused', () => {
    expect(refusal(() => read(['x'], [field('a', 'int32')])).key).toBe('document.edit.wholeNumber');
  });

  test('a double refuses a whole number it would change and a number it would turn into 0', () => {
    for (const text of ['9007199254740993', '-9007199254740993.0', '900719925474099.3e1', '1e-400']) {
      expect(refusal(() => read([text], [field('a', 'double')])).key).toBe('document.edit.doubleChanges');
    }
    for (const text of ['0.1234567890123456789', '1e23', '9007199254740993e2', '1152921504606846976', '+5', '0e-400', '.5', 'NaN']) {
      csvRowDocument([text], [field('a', 'double')], { emptyAsNull: true });
    }
  });

  test('JSON keeps its digits and cannot add fields', () => {
    const numbers = csvRowDocument(['{"n": 12345678901234567890.10}'], [field('a', 'ejson')], { emptyAsNull: true });
    expect(numbers).toContain('12345678901234567890.10');
    expect(refusal(() => read(['1, "b": 2'], [field('a', 'ejson')])).key).toBe('document.edit.enterJson');
  });
});

describe('paths', () => {
  test('address.city makes a nested document', () => {
    const fields = fieldsOf('address.city', 'name', 'address.geo.lat');
    expect(csvRowDocument(['Porto', 'Ana', '41.5'], fields, { emptyAsNull: true })).toBe(
      '{\n  "address": {\n    "city": "Porto",\n    "geo": {\n      "lat": 41.5\n    }\n  },\n  "name": "Ana"\n}'
    );
  });

  test('address together with address.city is refused', () => {
    for (const paths of [['address', 'address.city'], ['address.city', 'address']]) {
      const error = refusal(() => read(['a', 'b'], fieldsOf(...paths)));
      expect(error.key).toBe('document.edit.notAnObject');
      expect(error.params).toEqual({ parent: 'address', column: 'address.city' });
    }
    expect(fieldPathIssue(fieldsOf('address.city', 'address.zip'))).toBeNull();
  });

  test('the same path twice is refused', () => {
    expect(fieldPathIssue(fieldsOf('a.b', 'a.b'))?.key).toBe('document.edit.fieldTaken');
  });

  test('an empty part is refused in the reader’s language', () => {
    for (const path of ['a..b', '.a', 'a.', '']) {
      expect(fieldPathIssue(fieldsOf(path))?.key).toBe('document.edit.emptyPathPart');
    }
    const messages = (['en', 'pt-BR', 'es'] as const).map((locale) =>
      fieldPathIssue(fieldsOf('a..b'))!.text(translatorFor(locale).t)
    );
    expect(new Set(messages).size).toBe(3);
    for (const message of messages) expect(message).toContain('a..b');
  });

  test('a part that starts with $ is refused in the reader’s language', () => {
    for (const path of ['$date', 'born.$date', '$set.a']) {
      expect(fieldPathIssue(fieldsOf(path))?.key).toBe('document.edit.dollarPathPart');
    }
    expect(fieldPathIssue(fieldsOf('price$', 'us$.total'))).toBeNull();
    const messages = (['en', 'pt-BR', 'es'] as const).map((locale) =>
      fieldPathIssue(fieldsOf('born.$date'))!.text(translatorFor(locale).t)
    );
    expect(new Set(messages).size).toBe(3);
    for (const message of messages) expect(message).toContain('born.$date');
  });

  test('names from the file are only ever names', () => {
    const text = csvRowDocument(['1', '2'], fieldsOf('__proto__', 'say "hi"'), { emptyAsNull: true });
    expect(text).toBe('{\n  "__proto__": 1,\n  "say \\"hi\\"": 2\n}');
  });
});

describe('empty cells', () => {
  test('are left out, or empty text when emptyAsNull is off', () => {
    expect(read(['', 'x'], fieldsOf('a', 'b'))).toEqual({ b: 'x' });
    expect(read(['', 'x'], fieldsOf('a', 'b'), false)).toEqual({ a: '', b: 'x' });
  });

  test('of _id are left out either way, so the server can assign one', () => {
    for (const type of ['auto', 'string'] as const) {
      expect(read(['', 'x'], [field('_id', type, 0), field('a', 'auto', 1)], false)).toEqual({ a: 'x' });
      expect(read([' '], [field('_id', type)], false)).toEqual({});
    }
  });

  test('leave no empty object behind', () => {
    expect(read([''], fieldsOf('a.b'))).toEqual({});
  });

  test('of a type that is not text are left out either way', () => {
    expect(read(['', ' '], [field('a', 'int32', 0), field('b', 'date', 1)], false)).toEqual({});
  });

  test('that the record does not have are left out either way', () => {
    expect(read([{ missing: true }], [field('a')], false)).toEqual({});
  });
});
