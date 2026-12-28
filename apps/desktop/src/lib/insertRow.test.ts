import { describe, expect, test } from 'bun:test';
import type { ColumnDefinition, TableSchema } from '../types';
import {
  assignmentFromField,
  buildInsertSql,
  enumEditOptions,
  enumValuesFor,
  fieldError,
  hasDefault,
  initialFieldState,
  initialFields,
  isBooleanType,
  isDecimalType,
  isIntegerType,
  isJsonType,
  isLongTextType,
  isNullable,
  isReadOnlyColumn,
  isRequired,
  isTimestampType,
  validateFields,
} from './insertRow';
import { translatorFor } from '../i18n';

function column(name: string, extras: Partial<ColumnDefinition> = {}): ColumnDefinition {
  return { name, type: 'text', ...extras };
}

function users(columns: ColumnDefinition[]): TableSchema {
  return {
    id: 'public.users',
    name: 'users',
    schema: 'public',
    rowCount: 0,
    sizeMb: 0,
    tags: [],
    columns,
    indexes: [],
    createdAt: '',
    updatedAt: '',
  };
}

describe('type helpers', () => {
  test('classifies postgres-ish type names', () => {
    expect(isTimestampType('timestamptz')).toBe(true);
    expect(isTimestampType('date')).toBe(true);
    expect(isBooleanType('bool')).toBe(true);
    expect(isIntegerType('int4')).toBe(true);
    expect(isIntegerType('bigserial')).toBe(true);
    expect(isDecimalType('numeric')).toBe(true);
    expect(isJsonType('jsonb')).toBe(true);
    expect(isLongTextType('text')).toBe(true);
    expect(isLongTextType('jsonb')).toBe(true);
    expect(isBooleanType('bit')).toBe(true);
    expect(isReadOnlyColumn(column('id', { identity: { seed: 1, increment: 1 } }))).toBe(true);
    expect(isReadOnlyColumn(column('rv', { type: 'rowversion' }))).toBe(true);
    expect(isReadOnlyColumn(column('name'))).toBe(false);
  });
});

describe('enumValuesFor', () => {
  test('prefers enumValues then parses enum(...) from the type', () => {
    expect(enumValuesFor(column('role', { enumValues: ['admin', 'staff'] }))).toEqual([
      'admin',
      'staff',
    ]);
    expect(enumValuesFor(column('role', { type: "enum ('a', 'b')" }))).toEqual(['a', 'b']);
    expect(enumValuesFor(column('role'))).toEqual([]);
  });
});

describe('enumEditOptions', () => {
  const role = column('role', { enumValues: ['admin', 'staff'] });

  test('lists the enum values', () => {
    expect(enumEditOptions(role, 'admin')).toEqual(['admin', 'staff']);
    expect(enumEditOptions(role, '')).toEqual(['admin', 'staff']);
  });

  test('keeps a current value that is no longer a member', () => {
    expect(enumEditOptions(role, 'legacy')).toEqual(['legacy', 'admin', 'staff']);
  });

  test('is empty for non-enum columns', () => {
    expect(enumEditOptions(column('name'), 'x')).toEqual([]);
  });
});

describe('required / initial state', () => {
  test('required columns start in value mode; defaults and nullables do not', () => {
    const required = column('email', { isNullable: false });
    const withDefault = column('role', { defaultValue: 'customer', isNullable: false });
    const optional = column('bio', { isNullable: true });
    expect(isRequired(required)).toBe(true);
    expect(hasDefault(withDefault)).toBe(true);
    expect(isNullable(optional)).toBe(true);
    expect(initialFieldState(required)).toEqual({ mode: 'value', input: '' });
    expect(initialFieldState(withDefault)).toEqual({ mode: 'default', input: '' });
    expect(initialFieldState(optional)).toEqual({ mode: 'null', input: '' });
    expect(initialFields([required, optional]).email.mode).toBe('value');
  });
});

describe('fieldError / validateFields', () => {
  test('skips validation for default, null, and now modes', () => {
    const required = column('email', { isNullable: false });
    expect(fieldError(required, { mode: 'default', input: '' })).toBeNull();
    expect(fieldError(required, { mode: 'null', input: '' })).toBeNull();
    expect(fieldError(required, { mode: 'now', input: '' })).toBeNull();
  });

  test('rejects empty required values and mistyped input', () => {
    const required = column('email', { isNullable: false });
    const role = column('role', { enumValues: ['admin', 'staff'] });
    const flag = column('active', { type: 'boolean' });
    const age = column('age', { type: 'int4' });
    const price = column('price', { type: 'numeric' });
    const meta = column('meta', { type: 'jsonb' });
    expect(fieldError(required, { mode: 'value', input: '  ' })).toBe('This field is required');
    expect(fieldError(role, { mode: 'value', input: 'nope' })).toBe('Select a valid value');
    expect(fieldError(flag, { mode: 'value', input: 'yes' })).toBe('Invalid data type');
    expect(fieldError(age, { mode: 'value', input: '1.5' })).toBe('Invalid data type');
    expect(fieldError(price, { mode: 'value', input: 'x' })).toBe('Invalid data type');
    expect(fieldError(meta, { mode: 'value', input: '{bad' })).toBe('Invalid data type');
    expect(fieldError(age, { mode: 'value', input: '3' })).toBeNull();
    expect(fieldError(meta, { mode: 'value', input: '{"a":1}' })).toBeNull();
    expect(validateFields([required, age], { email: { mode: 'value', input: '' } })).toEqual({
      email: 'This field is required',
    });
  });
});

describe('assignmentFromField / buildInsertSql', () => {
  test('omits defaults, emits now(), and quotes literals', () => {
    const created = column('created_at', { type: 'timestamptz', defaultValue: 'now()' });
    const name = column('name', { isNullable: false });
    const active = column('active', { type: 'boolean' });
    expect(assignmentFromField(created, { mode: 'default', input: '' }, 'PostgreSQL')).toEqual({ kind: 'omit' });
    expect(assignmentFromField(created, { mode: 'now', input: '' }, 'PostgreSQL')).toEqual({
      kind: 'expr',
      sql: 'now()',
    });
    expect(assignmentFromField(name, { mode: 'null', input: '' }, 'PostgreSQL')).toEqual({ kind: 'null' });
    expect(assignmentFromField(active, { mode: 'value', input: 'true' }, 'PostgreSQL')).toEqual({
      kind: 'literal',
      value: true,
    });

    const sql = buildInsertSql(users([created, name, active]), {
      created_at: { mode: 'now', input: '' },
      name: { mode: 'value', input: "O'Brien" },
      active: { mode: 'value', input: 'false' },
    }, 'PostgreSQL');
    expect(sql).toBe(
      `INSERT INTO "public"."users" ("created_at", "name", "active") VALUES (now(), 'O''Brien', FALSE);`
    );
  });

  test('emits DEFAULT VALUES when every column is omitted', () => {
    const id = column('id', { type: 'int4', isPrimary: true, defaultValue: 'nextval' });
    expect(buildInsertSql(users([id]), { id: { mode: 'default', input: '' } }, 'PostgreSQL')).toBe(
      'INSERT INTO "public"."users" DEFAULT VALUES;'
    );
  });
});

describe('fieldError localized', () => {
  test('reads in Spanish', () => {
    const es = translatorFor('es').t;
    const column = { name: 'a', type: 'integer', isNullable: false } as ColumnDefinition;
    expect(fieldError(column, { mode: 'value', input: '' }, es)).toBe('Este campo es obligatorio');
    expect(fieldError(column, { mode: 'value', input: 'x' }, es)).toBe('Tipo de dato no válido');
  });
});

describe('buildInsertSql keeps what was typed', () => {
  const insert = (dialect: 'PostgreSQL' | 'MySQL' | 'SQLServer', type: string, input: string) => {
    const table = {
      id: 't', name: 't', schema: 's', rowCount: 0, sizeMb: 0, tags: [], indexes: [], createdAt: '', updatedAt: '',
      columns: [{ name: 'v', type }],
    };
    return buildInsertSql(table, { v: { mode: 'value', input } }, dialect).split('VALUES ')[1];
  };

  test('hex text in a text column stays text', () => {
    expect(insert('PostgreSQL', 'text', '\\xDEAD')).toBe("('\\xDEAD');");
    expect(insert('MySQL', 'varchar(20)', '\\xDEAD')).toBe("('\\\\xDEAD');");
    expect(insert('SQLServer', 'nvarchar(20)', '\\xDEAD')).toBe("(N'\\xDEAD');");
  });

  test('hex in a binary column is binary', () => {
    expect(insert('MySQL', 'varbinary(20)', '\\xDEAD')).toBe("(X'DEAD');");
    expect(insert('SQLServer', 'varbinary(20)', '0xDEAD')).toBe('(0xDEAD);');
  });

  test('an integer past 2^53 keeps its digits', () => {
    expect(insert('PostgreSQL', 'bigint', '9007199254740993')).toBe('(9007199254740993);');
  });
});
