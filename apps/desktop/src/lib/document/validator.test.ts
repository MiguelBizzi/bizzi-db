import { describe, expect, it } from 'bun:test';
import type { CollectionValidator } from '@db/shared';
import {
  MONGO_FIELD_TYPES,
  fieldErrors,
  fieldsFromValidator,
  validatorFromFields,
  type ValidatorField,
} from './validator';

const fields: ValidatorField[] = [
  { name: 'email', bsonType: 'string', required: true },
  { name: 'age', bsonType: 'int', required: false },
  { name: 'createdAt', bsonType: 'date', required: true },
];

describe('validatorFromFields', () => {
  it('empty fields → plain collection', () => {
    expect(validatorFromFields([], false)).toBeNull();
    expect(validatorFromFields([], true)).toBeNull();
  });

  it('ignores rows without a name', () => {
    expect(validatorFromFields([{ name: '  ', bsonType: 'string', required: true }], false)).toBeNull();
  });

  it('fields → $jsonSchema with required', () => {
    const validator = validatorFromFields(fields, false)!;
    expect(validator.kind).toBe('jsonSchema');
    expect(validator.level).toBe('moderate');
    expect(validator.action).toBe('warn');
    expect(JSON.parse(validator.schema)).toEqual({
      bsonType: 'object',
      required: ['email', 'createdAt'],
      properties: {
        email: { bsonType: 'string' },
        age: { bsonType: 'int' },
        createdAt: { bsonType: 'date' },
      },
    });
  });

  it('omits required when no field is required, since MongoDB rejects an empty list', () => {
    const validator = validatorFromFields([{ name: 'age', bsonType: 'int', required: false }], false)!;
    expect(JSON.parse(validator.schema)).toEqual({
      bsonType: 'object',
      properties: { age: { bsonType: 'int' } },
    });
  });

  it('trims field names', () => {
    const validator = validatorFromFields([{ name: ' email ', bsonType: 'string', required: true }], false)!;
    expect(JSON.parse(validator.schema).required).toEqual(['email']);
  });

  it('reject flag → error action', () => {
    expect(validatorFromFields(fields, true)!.action).toBe('error');
  });
});

describe('fieldsFromValidator', () => {
  it('fieldsFromValidator round-trips', () => {
    expect(fieldsFromValidator(validatorFromFields(fields, true))).toEqual({ fields, reject: true });
    expect(fieldsFromValidator(validatorFromFields(fields, false))).toEqual({ fields, reject: false });
  });

  it('reads the pretty text the server returns', () => {
    const validator: CollectionValidator = {
      kind: 'jsonSchema',
      schema: '{\n  "bsonType": "object",\n  "properties": {\n    "n": {\n      "bsonType": "long"\n    }\n  }\n}',
      level: 'moderate',
      action: 'warn',
    };
    expect(fieldsFromValidator(validator)).toEqual({
      fields: [{ name: 'n', bsonType: 'long', required: false }],
      reject: false,
    });
  });

  it('no validator → no fields', () => {
    expect(fieldsFromValidator(null)).toEqual({ fields: [], reject: false });
  });

  it('non-simple validator → null', () => {
    const base = validatorFromFields(fields, false)!;
    const schema = (value: unknown) => ({ ...base, schema: JSON.stringify(value) });
    const cases: CollectionValidator[] = [
      { ...base, kind: 'query', schema: '{ "age": { "$gte": 0 } }' },
      { ...base, level: 'strict' },
      { ...base, schema: 'not json' },
      schema(['a']),
      schema({ bsonType: 'object', properties: { a: { bsonType: 'string', minLength: 1 } } }),
      schema({ bsonType: 'object', properties: { a: { bsonType: ['string', 'null'] } } }),
      schema({ bsonType: 'object', properties: { a: { bsonType: 'binData' } } }),
      schema({ bsonType: 'object', required: ['b'], properties: { a: { bsonType: 'string' } } }),
      schema({ bsonType: 'object', additionalProperties: false, properties: {} }),
      schema({ properties: { a: { bsonType: 'string' } } }),
    ];
    for (const validator of cases) expect(fieldsFromValidator(validator)).toBeNull();
  });
});

describe('fieldErrors', () => {
  it('flags $ prefixes, dots and duplicates; blank rows are fine', () => {
    expect(
      fieldErrors([
        { name: 'ok', bsonType: 'string', required: false },
        { name: '$bad', bsonType: 'string', required: false },
        { name: 'a.b', bsonType: 'string', required: false },
        { name: 'ok', bsonType: 'int', required: false },
        { name: '', bsonType: 'int', required: false },
      ]),
    ).toEqual([
      null,
      'A field name cannot start with "$".',
      'A field name cannot contain ".".',
      'This field is listed twice.',
      null,
    ]);
  });
});

describe('MONGO_FIELD_TYPES', () => {
  it('lists the designer types in order', () => {
    expect(MONGO_FIELD_TYPES.map((t) => t.value)).toEqual([
      'string',
      'int',
      'long',
      'double',
      'decimal',
      'bool',
      'date',
      'objectId',
      'object',
      'array',
    ]);
  });
});
