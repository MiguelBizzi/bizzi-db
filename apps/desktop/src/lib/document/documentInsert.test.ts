import { describe, expect, test } from 'bun:test';
import type { ColumnDefinition, DocValue, TableSchema } from '@db/shared';
import { translatorFor } from '../../i18n';
import { initialFields } from '../insertRow';
import { DocEditError } from './docEdit';
import {
  cloneInsertFields,
  documentInsertFields,
  documentInsertTable,
  INSERT_VALUE_TYPES,
  insertDocumentText,
  insertValueTypes,
  jsonEditorStart,
  jsonInsertTemplate,
  type ExtraField,
} from './documentInsert';

const columns: ColumnDefinition[] = [
  { name: '_id', type: 'objectId', isPrimary: true, isNullable: false },
  { name: 'name', type: 'string', isNullable: true },
  { name: 'age', type: 'int', isNullable: true },
  { name: 'score', type: 'double', isNullable: true },
  { name: 'active', type: 'bool', isNullable: true },
  { name: 'address', type: 'object', isNullable: true },
  { name: 'seen', type: 'date', isNullable: true },
];

const value = (input: string) => ({ mode: 'value' as const, input });

describe('insertDocumentText', () => {
  test('default mode omits field and _id', () => {
    const fields = documentInsertFields(columns);
    expect(insertDocumentText(columns, fields, [])).toBe('{}');
    const text = insertDocumentText(columns, { ...fields, name: value('Ada') }, []);
    expect(text).toBe('{\n  "name": "Ada"\n}');
  });

  test('typed values follow the column type', () => {
    const fields = {
      ...documentInsertFields(columns),
      _id: value('507f1f77bcf86cd799439011'),
      name: value('42'),
      age: value('42'),
      score: value('1.5'),
      active: value('true'),
      address: value('{"city": "Lisbon"}'),
      seen: value('2024-01-31'),
    };
    expect(insertDocumentText(columns, fields, [])).toBe(
      [
        '{',
        '  "_id": {"$oid": "507f1f77bcf86cd799439011"},',
        '  "name": "42",',
        '  "age": 42,',
        '  "score": 1.5,',
        '  "active": true,',
        '  "address": {"city": "Lisbon"},',
        '  "seen": {"$date": "2024-01-31T00:00:00.000Z"}',
        '}',
      ].join('\n'),
    );
  });

  test('null and now modes', () => {
    const now = new Date('2025-03-04T05:06:07.000Z');
    const fields = { ...documentInsertFields(columns), name: { mode: 'null' as const, input: '' }, seen: { mode: 'now' as const, input: '' } };
    expect(insertDocumentText(columns, fields, [], now)).toBe(
      '{\n  "name": null,\n  "seen": {"$date": "2025-03-04T05:06:07.000Z"}\n}',
    );
  });

  test('a field type chosen in the drawer overrides the column type', () => {
    const fields = { ...documentInsertFields(columns), name: { mode: 'value' as const, input: '7', valueType: 'int64' } };
    expect(insertDocumentText(columns, fields, [])).toBe('{\n  "name": {"$numberLong": "7"}\n}');
  });

  test('extra fields appended in order', () => {
    const fields = { ...documentInsertFields(columns), name: value('Ada') };
    const extra: ExtraField[] = [
      { name: 'zeta', type: 'int32', value: '1' },
      { name: 'alpha', type: 'string', value: 'x' },
      { name: 'gone', type: 'null', value: '' },
      { name: 'tags', type: 'ejson', value: '["a", "b"]' },
    ];
    expect(insertDocumentText(columns, fields, extra)).toBe(
      '{\n  "name": "Ada",\n  "zeta": 1,\n  "alpha": "x",\n  "gone": null,\n  "tags": ["a", "b"]\n}',
    );
  });

  test('a value that does not fit its type names the field', () => {
    const fields = { ...documentInsertFields(columns), age: value('old') };
    expect(() => insertDocumentText(columns, fields, [])).toThrow('age: Int32 must be a whole number.');
  });

  test('extra fields need a unique name', () => {
    const fields = documentInsertFields(columns);
    expect(() => insertDocumentText(columns, fields, [{ name: ' ', type: 'string', value: '' }])).toThrow(
      'New fields need a name.',
    );
    expect(() => insertDocumentText(columns, fields, [{ name: 'age', type: 'string', value: '' }])).toThrow(
      'age is already a field.',
    );
  });

  test('an empty object/array value is refused', () => {
    const fields = { ...documentInsertFields(columns), address: value('  ') };
    expect(() => insertDocumentText(columns, fields, [])).toThrow('address: Enter a JSON value.');
  });
});

describe('documentInsertFields', () => {
  test('every field starts omitted, typed from its column', () => {
    const fields = documentInsertFields(columns);
    expect(fields._id).toEqual({ mode: 'default', input: '', valueType: 'objectId' });
    expect(fields.age).toEqual({ mode: 'default', input: '', valueType: 'int32' });
    expect(fields.address).toEqual({ mode: 'default', input: '', valueType: 'ejson' });
    expect(fields.name.valueType).toBe('string');
  });
});

describe('documentInsertTable', () => {
  test('columns get a default so the drawer offers omitting them and requires none', () => {
    const table = { id: 'db.people', name: 'people', schema: 'db', columns } as TableSchema;
    const insertTable = documentInsertTable(table);
    expect(insertTable.columns.map((c) => c.name)).toEqual(columns.map((c) => c.name));
    expect(insertTable.columns.every((c) => Boolean(c.defaultValue))).toBe(true);
    expect(Object.values(initialFields(insertTable.columns)).every((f) => f.mode === 'default')).toBe(true);
  });
});

describe('cloneInsertFields', () => {
  test('clone fields drop _id', () => {
    const doc: DocValue = {
      t: 'object',
      entries: [
        ['_id', { t: 'objectId', v: '507f1f77bcf86cd799439011' }],
        ['name', { t: 'string', v: 'Ada' }],
        ['age', { t: 'int64', v: '36' }],
        ['active', { t: 'null' }],
        ['address', { t: 'object', entries: [['city', { t: 'string', v: 'Lisbon' }]] }],
      ],
    };
    const fields = cloneInsertFields(columns, doc);
    expect(fields._id.mode).toBe('default');
    expect(fields.name).toEqual({ mode: 'value', input: 'Ada', valueType: 'string' });
    expect(fields.age).toEqual({ mode: 'value', input: '36', valueType: 'int64' });
    expect(fields.active.mode).toBe('null');
    expect(fields.address).toEqual({ mode: 'value', input: '{\n  "city": "Lisbon"\n}', valueType: 'ejson' });
    expect(fields.score.mode).toBe('default');
    expect(insertDocumentText(columns, fields, [])).toBe(
      '{\n  "name": "Ada",\n  "age": {"$numberLong": "36"},\n  "active": null,\n  "address": {\n    "city": "Lisbon"\n  }\n}',
    );
  });
});

describe('jsonInsertTemplate', () => {
  test('a new document starts as an empty object with the caret line ready', () => {
    expect(jsonInsertTemplate(null)).toBe('{\n  \n}');
  });

  test('a clone is the source in shell notation without _id', () => {
    const doc: DocValue = {
      t: 'object',
      entries: [
        ['_id', { t: 'objectId', v: '507f1f77bcf86cd799439011' }],
        ['name', { t: 'string', v: 'Ada' }],
        ['owner', { t: 'objectId', v: '64b7f1f77bcf86cd79943901' }],
        ['seen', { t: 'date', v: '2024-01-31T12:00:00Z' }],
        ['address', { t: 'object', entries: [['zip', { t: 'int64', v: '1000' }]] }],
      ],
    };
    expect(jsonInsertTemplate(doc)).toBe(
      '{\n  "name": "Ada",\n  "owner": ObjectId("64b7f1f77bcf86cd79943901"),\n  "seen": ISODate("2024-01-31T12:00:00Z"),\n  "address": {\n    "zip": NumberLong("1000")\n  }\n}',
    );
  });

  test('a clone with nothing but _id starts like a new document', () => {
    const doc: DocValue = { t: 'object', entries: [['_id', { t: 'int32', v: '1' }]] };
    expect(jsonInsertTemplate(doc)).toBe('{\n  \n}');
  });
});

describe('jsonEditorStart', () => {
  const source: DocValue = {
    t: 'object',
    entries: [
      ['_id', { t: 'objectId', v: '507f1f77bcf86cd799439011' }],
      ['name', { t: 'string', v: 'Ada' }],
    ],
  };
  const typed: DocValue = {
    t: 'object',
    entries: [
      ['name', { t: 'string', v: 'Grace' }],
      ['seen', { t: 'date', v: '2024-01-31T12:00:00Z' }],
    ],
  };
  const parseTo = (doc: DocValue) => async () => doc;
  const neverParse = async (): Promise<DocValue> => {
    throw new Error('parse must not run');
  };

  test('the menu command, with no form, opens the empty template', async () => {
    expect(await jsonEditorStart(null, neverParse)).toEqual({ text: '{\n  \n}', carried: false });
  });

  test('a pristine form opens the empty template', async () => {
    const form = { current: { text: '{}' }, initial: { text: '{}' }, cloneOf: null };
    expect(await jsonEditorStart(form, neverParse)).toEqual({ text: '{\n  \n}', carried: false });
  });

  test('a pristine clone opens the clone template', async () => {
    const preview = { text: '{\n  "name": "Ada"\n}' };
    const form = { current: preview, initial: { ...preview }, cloneOf: source };
    expect(await jsonEditorStart(form, neverParse)).toEqual({ text: '{\n  "name": "Ada"\n}', carried: false });
  });

  test('typed values are carried in shell notation, without an _id the form did not set', async () => {
    const preview = '{\n  "name": "Grace",\n  "seen": {"$date": "2024-01-31T12:00:00Z"}\n}';
    const parsed: string[] = [];
    const form = { current: { text: preview }, initial: { text: '{}' }, cloneOf: null };
    const start = await jsonEditorStart(form, async (text) => {
      parsed.push(text);
      return typed;
    });
    expect(parsed).toEqual([preview]);
    expect(start).toEqual({
      text: '{\n  "name": "Grace",\n  "seen": ISODate("2024-01-31T12:00:00Z")\n}',
      carried: true,
    });
  });

  test('an edited clone carries the form values, not the source row', async () => {
    const form = { current: { text: 'edited' }, initial: { text: '{\n  "name": "Ada"\n}' }, cloneOf: source };
    expect(await jsonEditorStart(form, parseTo(typed))).toEqual({
      text: '{\n  "name": "Grace",\n  "seen": ISODate("2024-01-31T12:00:00Z")\n}',
      carried: true,
    });
  });

  test('a form that cannot be built falls back to the template with a warning', async () => {
    const form = { current: { error: 'age: Enter a whole number.' }, initial: { text: '{\n  "name": "Ada"\n}' }, cloneOf: source };
    const start = await jsonEditorStart(form, neverParse);
    expect(start.text).toBe('{\n  "name": "Ada"\n}');
    expect(start.carried).toBe(false);
    expect(start.warning).toBe(
      "The form's values could not be carried over: age: Enter a whole number. Starting from the cloned document.",
    );
  });

  test('a form whose text does not parse falls back to the template with a warning', async () => {
    const form = { current: { text: '{ "a": }' }, initial: { text: '{}' }, cloneOf: null };
    const start = await jsonEditorStart(form, async () => {
      throw new Error('expected a value at line 1, column 8');
    });
    expect(start.text).toBe('{\n  \n}');
    expect(start.carried).toBe(false);
    expect(start.warning).toBe(
      "The form's values could not be carried over: expected a value at line 1, column 8. Starting from an empty document.",
    );
  });
});

describe('insert copy localized', () => {
  const es = translatorFor('es').t;
  const table = { id: 't', name: 't', schema: 's', columns: [{ name: '_id', type: 'objectId' }, { name: 'a', type: 'string' }] } as unknown as TableSchema;

  test('the default shown for a field left out reads in the reader locale; _id stays shell text', () => {
    const [id, field] = documentInsertTable(table, es).columns;
    expect(id.defaultValue).toBe('new ObjectId');
    expect(field.defaultValue).toBe('campo omitido');
    expect(documentInsertTable(table).columns[1].defaultValue).toBe('field left out');
  });

  test('field errors name the field first in every locale', () => {
    const column = { name: 'age', type: 'int' } as ColumnDefinition;
    const attempt = () => {
      try {
        insertDocumentText([column], { age: { mode: 'value', input: 'x', valueType: 'int32' } }, []);
      } catch (error) {
        return error as DocEditError;
      }
    };
    expect(attempt()?.message).toBe('age: Int32 must be a whole number.');
    expect(attempt()?.text(es)).toBe('age: Int32 debe ser un número entero.');
  });

  test('the JSON editor warning is written in the reader locale', async () => {
    const form = {
      initial: { text: 'a', error: undefined },
      current: { text: 'b', error: 'bad value' },
      cloneOf: null,
    };
    const start = await jsonEditorStart(form as never, async () => ({ t: 'object', entries: [] }), es);
    expect(start.warning).toBe('No se pudieron trasladar los valores del formulario: bad value. Se empieza con un documento vacío.');
  });

  test('the object type option is named per locale', () => {
    expect(insertValueTypes(es).at(-1)).toEqual({ value: 'ejson', label: 'Objeto / Array' });
    expect(INSERT_VALUE_TYPES.at(-1)?.label).toBe('Object / Array');
  });
});
