import type { CollectionValidator } from '@db/shared';

export interface ValidatorField {
  name: string;
  /** A `$jsonSchema` `bsonType` alias from `MONGO_FIELD_TYPES`. */
  bsonType: string;
  required: boolean;
}

export const MONGO_FIELD_TYPES: { value: string; label: string }[] = [
  { value: 'string', label: 'String' },
  { value: 'int', label: 'Int32' },
  { value: 'long', label: 'Int64' },
  { value: 'double', label: 'Double' },
  { value: 'decimal', label: 'Decimal128' },
  { value: 'bool', label: 'Boolean' },
  { value: 'date', label: 'Date' },
  { value: 'objectId', label: 'ObjectId' },
  { value: 'object', label: 'Object' },
  { value: 'array', label: 'Array' },
];

const FIELD_TYPES = new Set(MONGO_FIELD_TYPES.map((t) => t.value));

export function emptyValidatorField(): ValidatorField {
  return { name: '', bsonType: 'string', required: false };
}

/** `null` means a plain collection: rows without a name are ignored. */
export function validatorFromFields(fields: ValidatorField[], reject: boolean): CollectionValidator | null {
  const named = fields
    .map((field) => ({ ...field, name: field.name.trim() }))
    .filter((field) => field.name !== '');
  if (named.length === 0) return null;
  const required = named.filter((field) => field.required).map((field) => field.name);
  const schema: Record<string, unknown> = { bsonType: 'object' };
  // MongoDB refuses `required: []`.
  if (required.length > 0) schema.required = required;
  schema.properties = Object.fromEntries(named.map((field) => [field.name, { bsonType: field.bsonType }]));
  return {
    kind: 'jsonSchema',
    schema: JSON.stringify(schema, null, 2),
    level: 'moderate',
    action: reject ? 'error' : 'warn',
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * `null` when the validator holds anything the field grid cannot show without
 * losing it: a query validator, another validation level, extra keywords, or
 * a type outside `MONGO_FIELD_TYPES`.
 */
export function fieldsFromValidator(
  validator: CollectionValidator | null,
): { fields: ValidatorField[]; reject: boolean } | null {
  if (!validator) return { fields: [], reject: false };
  if (validator.kind !== 'jsonSchema' || validator.level !== 'moderate') return null;
  let schema: unknown;
  try {
    schema = JSON.parse(validator.schema);
  } catch {
    return null;
  }
  if (!isPlainObject(schema) || schema.bsonType !== 'object') return null;
  if (Object.keys(schema).some((key) => !['bsonType', 'required', 'properties'].includes(key))) return null;

  const properties = schema.properties ?? {};
  const required = schema.required ?? [];
  if (!isPlainObject(properties) || !Array.isArray(required)) return null;

  const fields: ValidatorField[] = [];
  for (const [name, spec] of Object.entries(properties)) {
    if (!isPlainObject(spec) || Object.keys(spec).length !== 1) return null;
    if (typeof spec.bsonType !== 'string' || !FIELD_TYPES.has(spec.bsonType)) return null;
    fields.push({ name, bsonType: spec.bsonType, required: required.includes(name) });
  }
  if (required.some((name) => typeof name !== 'string' || !Object.hasOwn(properties, name))) return null;
  return { fields, reject: validator.action === 'error' };
}

/** One message per row, or `null`; blank rows are skipped when the validator is built. */
export function fieldErrors(fields: ValidatorField[]): (string | null)[] {
  const seen = new Set<string>();
  return fields.map((field) => {
    const name = field.name.trim();
    if (name === '') return null;
    if (name.startsWith('$')) return 'A field name cannot start with "$".';
    if (name.includes('.')) return 'A field name cannot contain ".".';
    if (seen.has(name)) return 'This field is listed twice.';
    seen.add(name);
    return null;
  });
}
