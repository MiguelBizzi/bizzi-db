import { describe, expect, test } from 'bun:test';
import { dialectMeta } from '@db/database';
import { accessDdlFor, insertSqlFor, objectDdlFor, platformDdlFor, tableDdlFor } from './registry';

describe('objectDdlFor', () => {
  test('provides PostgreSQL and nothing for dialects not built yet', () => {
    expect(objectDdlFor('PostgreSQL')?.createIndex).toBeFunction();
    expect(objectDdlFor('MySQL')?.createIndex).toBeFunction();
    expect(objectDdlFor('SQLite')).toBeUndefined();
  });
});

describe('lookups by SQL family', () => {
  test('Supabase gets the PostgreSQL builders', () => {
    const { emptyViewDraft, createView, copyView, planViewChange, ...shared } = objectDdlFor('PostgreSQL')!;
    expect(objectDdlFor('Supabase')).toMatchObject(shared);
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

describe('accessDdlFor', () => {
  test('is defined only for engines with row level security', () => {
    expect(accessDdlFor('Supabase')).toBeDefined();
    for (const dialect of ['PostgreSQL', 'MySQL', 'SQLServer', 'MongoDB', 'SQLite'] as const) {
      expect(accessDdlFor(dialect)).toBeUndefined();
    }
  });
});

describe('platformDdlFor', () => {
  test('is defined exactly for the engines with a project overview', () => {
    for (const dialect of ['Supabase', 'PostgreSQL', 'MySQL', 'SQLServer', 'MongoDB', 'SQLite'] as const) {
      const overview = Boolean(dialectMeta(dialect)?.capabilities.platformOverview);
      expect(platformDdlFor(dialect) !== undefined).toBe(overview);
    }
  });
});
