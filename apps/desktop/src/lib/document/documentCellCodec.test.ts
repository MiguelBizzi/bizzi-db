import { describe, expect, test } from 'bun:test';
import type { ColumnDefinition, DocValue } from '@db/shared';
import { translatorFor } from '../../i18n';
import { canOpenJson, CellParseError } from '../cellCodec';
import { filterFromCell } from '../tableCellActions';
import {
  cellDocValue,
  documentCellCodec as codec,
  MISSING_FIELD,
  REMOVE_FIELD,
  scalarTypeForColumn,
} from './documentCellCodec';

const col = (name: string, type = 'string'): ColumnDefinition => ({ name, type, isNullable: true });
const int32 = (v: string): DocValue => ({ t: 'int32', v });
const int64 = (v: string): DocValue => ({ t: 'int64', v });
const str = (v: string): DocValue => ({ t: 'string', v });
const NULL: DocValue = { t: 'null' };
const obj: DocValue = { t: 'object', entries: [['a', int32('1')], ['b', str('x')]] };
const arr: DocValue = { t: 'array', items: [int32('1'), int32('2'), int32('3')] };

describe('documentCellCodec', () => {
  test('missing is not null', () => {
    expect(Object.isFrozen(MISSING_FIELD)).toBe(true);
    expect(Object.isFrozen(REMOVE_FIELD)).toBe(true);
    expect(codec.display(MISSING_FIELD, col('n'))).toEqual({ kind: 'missing', text: '' });
    expect(codec.display(NULL, col('n'))).toEqual({ kind: 'null', text: 'NULL' });
    expect(codec.equal(MISSING_FIELD, MISSING_FIELD)).toBe(true);
    expect(codec.equal(MISSING_FIELD, NULL)).toBe(false);
    expect(codec.parse('42', col('n', 'int'), MISSING_FIELD)).toEqual(int32('42'));
    expect(codec.parse('42', col('n', 'int'), NULL)).toEqual(int32('42'));
    expect(codec.editText(MISSING_FIELD, col('n'))).toBe('');
    expect(codec.insertText(MISSING_FIELD)).toBe('');
  });

  test('an untouched editor on a missing or null cell is no change', () => {
    expect(codec.parse('', col('n', 'int'), MISSING_FIELD)).toBe(MISSING_FIELD);
    expect(codec.parse('', col('n', 'int'), NULL)).toEqual(NULL);
  });

  test('editing int64 stays int64', () => {
    const previous = int64('9007199254740993');
    expect(codec.editText(previous, col('n', 'long'))).toBe('9007199254740993');
    expect(codec.parse('12', col('n', 'mixed'), previous)).toEqual(int64('12'));
    expect(codec.equal(previous, codec.parse('9007199254740993', col('n'), previous))).toBe(true);
    expect(() => codec.parse('1.5', col('n'), previous)).toThrow(CellParseError);
  });

  test('decimal and date round-trip', () => {
    const dec: DocValue = { t: 'decimal128', v: '12.50' };
    expect(codec.parse(codec.editText(dec, col('p')), col('p'), dec)).toEqual(dec);
    const date: DocValue = { t: 'date', v: '2024-01-31T12:00:00.000Z' };
    expect(codec.parse(codec.editText(date, col('d')), col('d'), date)).toEqual(date);
    expect(codec.parse('2024-02-01', col('d'), date)).toEqual({ t: 'date', v: '2024-02-01T00:00:00.000Z' });
    expect(() => codec.parse('tomorrow', col('d'), date)).toThrow('Date must be ISO 8601');
  });

  test('an empty edit of a string cell stays an empty string', () => {
    expect(codec.parse('', col('s'), str('abc'))).toEqual(str(''));
  });

  test('json cells use previewText', () => {
    expect(codec.isJson(obj, col('o'))).toBe(true);
    expect(codec.isJson(arr, col('o'))).toBe(true);
    expect(codec.isJson(str('x'), col('o'))).toBe(false);
    expect(codec.isJson(MISSING_FIELD, col('o'))).toBe(false);
    expect(codec.display(obj, col('o'))).toEqual({ kind: 'json', text: '{ a: 1, b: "x" }' });
    expect(codec.display(arr, col('o'))).toEqual({ kind: 'json', text: '[1, 2, 3]' });
  });

  test('strings drop quotes only in string columns', () => {
    expect(codec.display(str('Ada Lovelace'), col('s', 'string'))).toEqual({ kind: 'text', text: 'Ada Lovelace' });
    expect(codec.display(str('thirty-one'), col('s', 'mixed'))).toEqual({ kind: 'text', text: '"thirty-one"' });
    expect(codec.display(str(''), col('s', 'string'))).toEqual({ kind: 'text', text: '""' });
    expect(codec.display(str('a\n\nb'), col('s', 'string')).text).toBe('a b');
    expect(codec.display(str('a\r\nb'), col('s', 'mixed')).text).toBe('"a b"');
  });

  test('newline runs collapse the same across any length', () => {
    const naive = (t: string) => t.replace(/\s*[\r\n]+\s*/g, ' ');
    for (const text of ['a' + '\n'.repeat(300) + 'b', '\n'.repeat(400) + 'a', 'a' + '\r\n'.repeat(300)]) {
      expect(codec.display(str(text), col('s', 'string')).text).toBe(naive(text));
      expect(codec.display(str(text), col('s', 'mixed')).text).toBe(JSON.stringify(naive(text)));
    }
  });

  test('scalars display as previewText and booleans as bool', () => {
    expect(codec.display(str('Ada'), col('s'))).toEqual({ kind: 'text', text: 'Ada' });
    expect(codec.display({ t: 'objectId', v: 'a'.repeat(24) }, col('_id'))).toEqual({
      kind: 'text',
      text: `ObjectId('${'a'.repeat(24)}')`,
    });
    expect(codec.display({ t: 'bool', v: true }, col('b'))).toEqual({ kind: 'bool', text: 'true' });
    expect(codec.boolValue({ t: 'bool', v: false })).toBe(false);
    expect(codec.boolValue({ t: 'bool', v: true })).toBe(true);
    expect(codec.boolValue(str('true'))).toBeNull();
  });

  test('remove field offered except on _id', () => {
    expect(codec.extraSetActions?.(col('name'))).toEqual([
      { id: 'remove-field', label: 'Remove field', value: REMOVE_FIELD },
    ]);
    expect(codec.extraSetActions?.({ name: '_id', type: 'objectId', isPrimary: true })).toEqual([]);
  });

  test('Set as Empty only where an empty string keeps the field a string', () => {
    expect(codec.allowsEmpty?.(str('x'), col('name'))).toBe(true);
    expect(codec.allowsEmpty?.(NULL, col('name'))).toBe(true);
    expect(codec.allowsEmpty?.(MISSING_FIELD, col('name'))).toBe(true);
    expect(codec.allowsEmpty?.(int32('1'), col('n', 'int'))).toBe(false);
    expect(codec.allowsEmpty?.(NULL, col('n', 'int'))).toBe(false);
    expect(codec.allowsEmpty?.(MISSING_FIELD, col('n', 'long'))).toBe(false);
    expect(codec.allowsEmpty?.(obj, col('o', 'object'))).toBe(false);
  });

  test('values the grid stages itself read as BSON', () => {
    // "Set as NULL" and "Set as Empty" stage raw null and ''.
    expect(cellDocValue(null)).toEqual(NULL);
    expect(cellDocValue(undefined)).toEqual(NULL);
    expect(cellDocValue('')).toEqual(str(''));
    expect(cellDocValue(MISSING_FIELD)).toBe(MISSING_FIELD);
    expect(codec.display(null, col('n'))).toEqual({ kind: 'null', text: 'NULL' });
    expect(codec.equal(null, NULL)).toBe(true);
    expect(codec.display(REMOVE_FIELD, col('n'))).toEqual({ kind: 'missing', text: '' });
  });

  test('grid cannot edit other BSON types inline', () => {
    const regex: DocValue = { t: 'regex', pattern: 'a', options: 'i' };
    expect(codec.parse('', col('r'), regex)).toBe(regex);
    expect(() => codec.parse('x', col('r'), regex)).toThrow(CellParseError);
  });

  test('null and missing filter as IS NULL; numbers offer greater/less than', () => {
    expect(codec.isNull(NULL)).toBe(true);
    expect(codec.isNull(MISSING_FIELD)).toBe(true);
    expect(codec.isNull(str(''))).toBe(false);
    expect(filterFromCell('n', 'equals', NULL, 'f1', codec)).toMatchObject({ operator: 'IS NULL' });
    expect(filterFromCell('n', 'notEquals', MISSING_FIELD, 'f1', codec)).toMatchObject({
      operator: 'IS NOT NULL',
    });
    expect(filterFromCell('s', 'equals', str('Ada'), 'f1', codec)).toMatchObject({ operator: '=', value: 'Ada' });
    for (const v of [int32('1'), int64('1'), { t: 'double', v: '1.5' }, { t: 'decimal128', v: '1' }] as DocValue[]) {
      expect(codec.isNumeric(v, col('n', 'mixed'))).toBe(true);
    }
    expect(codec.isNumeric(str('1'), col('n', 'int'))).toBe(false);
    expect(codec.isNumeric(NULL, col('n', 'int'))).toBe(false);
  });

  test('search, clipboard and filter text are the plain value', () => {
    expect(codec.searchText(str('Ada'))).toBe('Ada');
    expect(codec.clipboardText(int64('5'))).toBe('5');
    expect(codec.filterText({ t: 'objectId', v: 'b'.repeat(24) })).toBe('b'.repeat(24));
    expect(codec.searchText(NULL)).toBe('');
    expect(codec.clipboardText(MISSING_FIELD)).toBe('');
    expect(codec.clipboardText(obj)).toBe('{\n  "a": 1,\n  "b": "x"\n}');
  });

  test('sortKey orders numbers numerically and leaves null and missing first', () => {
    expect(codec.sortKey(int64('10'))).toBe(10);
    expect(codec.sortKey({ t: 'double', v: '2.5' })).toBe(2.5);
    expect(codec.sortKey({ t: 'date', v: '2024-01-31T00:00:00.000Z' })).toBe('2024-01-31T00:00:00.000Z');
    expect(codec.sortKey(str('a'))).toBe('"a"');
    expect(codec.sortKey(NULL)).toBeNull();
    expect(codec.sortKey(MISSING_FIELD)).toBeNull();
  });

  test('rowKey is the editable text of _id', () => {
    expect(codec.rowKey?.({ t: 'objectId', v: 'c'.repeat(24) })).toBe(`{"$oid": "${'c'.repeat(24)}"}`);
    expect(codec.rowKey?.(int32('1'))).not.toBe(codec.rowKey?.(str('1')));
  });

  test('rowKey of _id text staged in Pending Changes is that text', () => {
    const id: DocValue = { t: 'objectId', v: 'c'.repeat(24) };
    expect(codec.rowKey?.(codec.rowKey?.(id))).toBe(codec.rowKey?.(id));
    expect(codec.rowKey?.(codec.rowKey?.(str('a')))).toBe(codec.rowKey?.(str('a')));
  });

  test('insertText is the preview text', () => {
    expect(codec.insertText(str('x'))).toBe('"x"');
    expect(codec.insertText(obj)).toBe('{ 2 fields }');
  });
});

describe('scalarTypeForColumn', () => {
  test('maps BSON aliases to editor types', () => {
    expect(scalarTypeForColumn(col('a', 'int'))).toBe('int32');
    expect(scalarTypeForColumn(col('a', 'long'))).toBe('int64');
    expect(scalarTypeForColumn(col('a', 'double'))).toBe('double');
    expect(scalarTypeForColumn(col('a', 'decimal'))).toBe('decimal128');
    expect(scalarTypeForColumn(col('a', 'bool'))).toBe('bool');
    expect(scalarTypeForColumn(col('a', 'date'))).toBe('date');
    expect(scalarTypeForColumn(col('a', 'objectId'))).toBe('objectId');
    expect(scalarTypeForColumn(col('a', 'mixed'))).toBe('string');
    expect(scalarTypeForColumn(col('a', 'object'))).toBe('string');
  });
});

describe('nested value editor', () => {
  test('shows the document, never the wire shape', () => {
    const address: DocValue = { t: 'object', entries: [['t', { t: 'string', v: 'x' }], ['a.b', { t: 'int64', v: '2' }]] };
    expect(codec.json.formatText(codec.json.toTree(address))).toBe('{\n  "t": "x",\n  "a.b": NumberLong("2")\n}');
  });

  test('only objects and arrays open; a field the document lacks does not', () => {
    expect(canOpenJson(obj, col('o'), codec)).toBe(true);
    expect(canOpenJson(str('{"a": 1}'), col('s'), codec)).toBe(false);
    expect(canOpenJson(MISSING_FIELD, col('o'), codec)).toBe(false);
    expect(canOpenJson(REMOVE_FIELD, col('o'), codec)).toBe(false);
  });

  test('a plain object is never turned into "[object Object]"', () => {
    expect(() => cellDocValue({ city: 'Porto' })).toThrow(CellParseError);
  });
});

describe('documentCellCodec messages localized', () => {
  test('a refused cell reads in the reader locale', () => {
    const pt = translatorFor('pt-BR').t;
    const attempt = (run: () => unknown) => {
      try {
        run();
      } catch (error) {
        return error as CellParseError;
      }
    };
    const refused = attempt(() => codec.parse('abc', col('n'), { t: 'int32', v: '1' }));
    expect(refused).toBeInstanceOf(CellParseError);
    expect(refused?.message).toBe('Int32 must be a whole number.');
    expect(refused?.text(pt)).toBe('Int32 deve ser um número inteiro.');
    const regexRefused = attempt(() => codec.parse('x', col('r'), { t: 'regex', pattern: 'a', options: '' }));
    expect(regexRefused?.text(translatorFor('es').t)).toBe(
      'Los valores Regex no se pueden editar en la cuadrícula. Usa Editar documento….',
    );
    expect(attempt(() => cellDocValue({ city: 'Porto' }))?.text(pt)).toBe(
      'A grade não consegue ler este valor.',
    );
  });

  test('the Remove field action label', () => {
    const [action] = codec.extraSetActions?.(col('a'), translatorFor('es').t) ?? [];
    expect(action?.label).toBe('Quitar campo');
  });
});

describe('insertText localized', () => {
  test('container summaries of a staged insert read in the reader locale', () => {
    const value: DocValue = { t: 'object', entries: [['a', { t: 'int32', v: '1' }]] };
    expect(codec.insertText(value)).toBe('{ 1 field }');
    expect(codec.insertText(value, translatorFor('pt-BR').t)).toBe('{ 1 campo }');
  });
});
