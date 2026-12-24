import { describe, expect, test } from 'bun:test';
import { tEn, translatorFor } from '../i18n';
import type { TableSchema } from '../types';
import {
  creatableSchemas,
  designerSchemas,
  hasNoOwnTables,
  inScope,
  isStructureLocked,
  managedByMessage,
  resolveSchemaScope,
  rowSecurityBadge,
  rowsLockedReason,
  rowsReadOnlyReason,
  schemaFromSelectValue,
  schemaScopeOptions,
  schemaSelectValue,
} from './schemaScope';

const pg = [{ schema: 'public' }, { schema: 'sales' }];
const sb = [{ schema: 'public' }, { schema: 'auth', managed: true }];

describe('resolveSchemaScope', () => {
  test('starts on the user schemas only when the platform owns some', () => {
    expect(resolveSchemaScope(null, pg)).toBe('ALL');
    expect(resolveSchemaScope(null, sb)).toBe('USER');
  });

  test('drops "Your schemas" after switching to a connection without managed objects', () => {
    expect(resolveSchemaScope('USER', pg)).toBe('ALL');
  });

  test('keeps a choice the connection can still show', () => {
    expect(resolveSchemaScope('ALL', sb)).toBe('ALL');
    expect(resolveSchemaScope('USER', sb)).toBe('USER');
    expect(resolveSchemaScope({ schema: 'auth' }, sb)).toEqual({ schema: 'auth' });
  });

  test('falls back to the default when the selected schema is gone', () => {
    expect(resolveSchemaScope({ schema: 'sales' }, sb)).toBe('USER');
    expect(resolveSchemaScope({ schema: 'auth' }, pg)).toBe('ALL');
  });
});

describe('inScope', () => {
  test('"Your schemas" hides managed objects, which stay reachable otherwise', () => {
    expect(inScope('USER', sb[0])).toBe(true);
    expect(inScope('USER', sb[1])).toBe(false);
    expect(inScope('ALL', sb[1])).toBe(true);
    expect(inScope({ schema: 'auth' }, sb[1])).toBe(true);
    expect(inScope({ schema: 'auth' }, sb[0])).toBe(false);
  });
});

describe('creatableSchemas', () => {
  test('lists each unmanaged schema once, in order', () => {
    expect(creatableSchemas(sb)).toEqual(['public']);
    expect(creatableSchemas(pg)).toEqual(['public', 'sales']);
    expect(creatableSchemas([...pg, ...pg])).toEqual(['public', 'sales']);
    expect(creatableSchemas([sb[1]])).toEqual([]);
  });
});

describe('schemaScopeOptions', () => {
  const values = (objects: { schema: string; managed?: boolean }[]) =>
    schemaScopeOptions(objects, tEn, 'Supabase').map((option) => [option.value, option.label]);

  test('without managed objects offers all schemas then each one', () => {
    expect(values(pg)).toEqual([
      ['ALL', 'All schemas'],
      ['schema:public', 'public'],
      ['schema:sales', 'sales'],
    ]);
  });

  test('puts "Your schemas" first and managed schemas last, with the engine suffix', () => {
    expect(values([sb[1], ...pg])).toEqual([
      ['USER', 'Your schemas'],
      ['ALL', 'All schemas'],
      ['schema:public', 'public'],
      ['schema:sales', 'sales'],
      ['schema:auth', 'auth (Supabase)'],
    ]);
  });

  test('select values round trip, even for a schema named like a scope', () => {
    for (const scope of ['ALL', 'USER', { schema: 'ALL' }, { schema: 'auth' }] as const) {
      expect(schemaFromSelectValue(schemaSelectValue(scope))).toEqual(scope);
    }
  });
});

describe('isStructureLocked', () => {
  const tables = [{ id: 'auth.users', managed: true }, { id: 'public.todos' }];

  test('is true only for a managed table', () => {
    expect(isStructureLocked(tables, 'auth.users')).toBe(true);
    expect(isStructureLocked(tables, 'public.todos')).toBe(false);
    expect(isStructureLocked(tables, 'gone')).toBe(false);
    expect(isStructureLocked(tables, undefined)).toBe(false);
    expect(isStructureLocked(undefined, 'auth.users')).toBe(false);
  });
});

describe('rowsReadOnlyReason', () => {
  const rows = (schema: string, name: string) => ({ schema, name, rowsReadOnly: true });

  test('is absent for tables whose rows can change', () => {
    expect(rowsReadOnlyReason({ schema: 'auth', name: 'users' }, tEn)).toBeUndefined();
  });

  test('explains that stored files are not touched', () => {
    expect(rowsReadOnlyReason(rows('storage', 'objects'), tEn)).toBe(
      'Deleting or editing these rows does not change the stored files. Use the Storage API or the Supabase dashboard.',
    );
  });

  test('says the platform refuses changes to its other locked tables', () => {
    expect(rowsReadOnlyReason(rows('auth', 'schema_migrations'), tEn)).toBe(
      'Supabase does not allow changes to this table.',
    );
    expect(rowsReadOnlyReason(rows('storage', 'migrations'), translatorFor('es').t)).toBeTruthy();
  });
});

describe('rowsLockedReason', () => {
  const table = (isPrimary: boolean, extras = {}) => ({
    schema: 'public',
    name: 'log',
    columns: [{ name: 'id', type: 'int4', isPrimary }],
    ...extras,
  });

  test('is absent for a table with a primary key', () => {
    expect(rowsLockedReason(table(true), tEn)).toBeUndefined();
  });

  test('says why rows without a primary key cannot change', () => {
    expect(rowsLockedReason(table(false), tEn)).toBe(
      'This table has no primary key, so its rows cannot be edited or deleted. You can still insert rows.',
    );
    expect(rowsLockedReason(table(false, { isView: true }), tEn)).toBe('Views cannot be edited.');
  });

  test('gives the platform reason first', () => {
    expect(rowsLockedReason(table(false, { rowsReadOnly: true }), tEn)).toBe(
      'Supabase does not allow changes to this table.',
    );
  });
});

describe('designerSchemas', () => {
  const platformOnly = [{ schema: 'auth', managed: true }, { schema: 'storage', managed: true }];

  test('offers the default schema when every object belongs to the platform', () => {
    expect(designerSchemas(platformOnly, 'public')).toEqual(['public']);
  });

  test('keeps the default schema beside the ones the user already uses', () => {
    expect(designerSchemas([...platformOnly, { schema: 'app' }], 'public')).toEqual(['public', 'app']);
    expect(designerSchemas([...platformOnly, ...pg], 'public')).toEqual(['public', 'sales']);
  });

  test('adds nothing to a connection without managed objects', () => {
    expect(designerSchemas([], 'dbo')).toEqual([]);
    expect(designerSchemas(pg, 'public')).toEqual(['public', 'sales']);
  });
});

describe('hasNoOwnTables', () => {
  test('is true for an unsearched "Your schemas" list with nothing in it', () => {
    expect(hasNoOwnTables('USER', [sb[1]], '')).toBe(true);
    expect(hasNoOwnTables('USER', [], '')).toBe(true);
  });

  test('is false when a search, another scope or a table explains the list', () => {
    expect(hasNoOwnTables('USER', [sb[1]], 'todo')).toBe(false);
    expect(hasNoOwnTables('ALL', [], '')).toBe(false);
    expect(hasNoOwnTables({ schema: 'public' }, [], '')).toBe(false);
    expect(hasNoOwnTables('USER', sb, '')).toBe(false);
  });
});

describe('managedByMessage', () => {
  test('names the engine', () => {
    expect(managedByMessage('Supabase', tEn)).toBe('Managed by Supabase. Its structure cannot be changed here.');
  });
});

describe('rowSecurityBadge', () => {
  const table = (extra: Partial<TableSchema> = {}) =>
    ({ id: 'public.todos', schema: 'public', name: 'todos', rowSecurity: false, ...extra }) as TableSchema;

  test('flags a table of the default schema with row level security off', () => {
    expect(rowSecurityBadge(table(), 'public')).toBe('off');
  });

  test('stays quiet when it is on or could not be read', () => {
    expect(rowSecurityBadge(table({ rowSecurity: true }), 'public')).toBeNull();
    expect(rowSecurityBadge(table({ rowSecurity: undefined }), 'public')).toBeNull();
  });

  test('ignores views, platform tables and other schemas', () => {
    expect(rowSecurityBadge(table({ isView: true }), 'public')).toBeNull();
    expect(rowSecurityBadge(table({ managed: true }), 'public')).toBeNull();
    expect(rowSecurityBadge(table({ schema: 'app' }), 'public')).toBeNull();
  });
});
