import { describe, expect, test } from 'bun:test';
import { insertSqlFor, objectDdlFor, tableDdlFor } from './registry';

describe('objectDdlFor', () => {
  test('provides PostgreSQL and nothing for dialects not built yet', () => {
    expect(objectDdlFor('PostgreSQL')?.createIndex).toBeFunction();
    expect(objectDdlFor('MySQL')?.createIndex).toBeFunction();
    expect(objectDdlFor('SQLite')).toBeUndefined();
  });
});

describe('lookups by SQL family', () => {
  test('Supabase gets the PostgreSQL builders', () => {
    expect(objectDdlFor('Supabase')).toBe(objectDdlFor('PostgreSQL')!);
    expect(tableDdlFor('Supabase')).toBe(tableDdlFor('PostgreSQL')!);
  });

  test('Supabase inserts read like PostgreSQL ones', () => {
    const table = { id: 'public.t', name: 't', schema: 'public', columns: [], indexes: [] };
    expect(insertSqlFor(table as never, {}, 'Supabase')).toBe(
      insertSqlFor(table as never, {}, 'PostgreSQL'),
    );
  });

  test('a document engine has no SQL builders', () => {
    expect(objectDdlFor('MongoDB')).toBeUndefined();
    expect(tableDdlFor('MongoDB')).toBeUndefined();
  });
});
