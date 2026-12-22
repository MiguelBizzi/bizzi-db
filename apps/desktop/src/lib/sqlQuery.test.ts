import { describe, expect, test } from 'bun:test';
import { defaultQuerySql, newQuerySql, nextUntitledQueryTitle, queryErrorText, resultTabLabel } from './sqlQuery';

describe('defaultQuerySql', () => {
  test('qualifies schema and table with Postgres identifiers', () => {
    expect(defaultQuerySql({ schema: 'shop', name: 'users' }, 'PostgreSQL')).toBe(
      'SELECT * FROM "shop"."users" LIMIT 50;'
    );
  });

  test('escapes quotes in identifiers', () => {
    expect(defaultQuerySql({ schema: 'we"ird', name: 't' }, 'PostgreSQL')).toBe(
      'SELECT * FROM "we""ird"."t" LIMIT 50;'
    );
  });

  test('falls back to pg_catalog when no table is available', () => {
    expect(defaultQuerySql(undefined, 'PostgreSQL')).toBe('SELECT * FROM pg_catalog.pg_tables LIMIT 50;');
  });
});

describe('newQuerySql', () => {
  const authUsers = { schema: 'auth', name: 'users', managed: true };
  const todos = { schema: 'public', name: 'todos' };
  const posts = { schema: 'public', name: 'posts' };

  test('starts from the first table the platform does not own', () => {
    expect(newQuerySql([authUsers, todos, posts], 'Supabase')).toBe('SELECT * FROM "public"."todos" LIMIT 50;');
  });

  test('uses the empty editor text when the platform owns every table', () => {
    expect(newQuerySql([authUsers], 'Supabase')).toBe(defaultQuerySql(undefined, 'Supabase'));
  });

  test('starts from the first table when nothing is managed', () => {
    for (const dialect of ['PostgreSQL', 'MySQL', 'SQLServer'] as const) {
      expect(newQuerySql([posts, todos], dialect)).toBe(defaultQuerySql(posts, dialect));
      expect(newQuerySql([], dialect)).toBe(defaultQuerySql(undefined, dialect));
    }
  });
});

describe('nextUntitledQueryTitle', () => {
  test('uses Untitled Query when unused', () => {
    expect(nextUntitledQueryTitle([])).toBe('Untitled Query');
    expect(nextUntitledQueryTitle(['Query 1', 'shop.users'])).toBe('Untitled Query');
  });

  test('appends a number when Untitled Query is taken', () => {
    expect(nextUntitledQueryTitle(['Untitled Query'])).toBe('Untitled Query 2');
    expect(nextUntitledQueryTitle(['Untitled Query', 'Untitled Query 2'])).toBe(
      'Untitled Query 3'
    );
  });
});

describe('queryErrorText', () => {
  test('uses the server message when present', () => {
    expect(queryErrorText('relation "users" does not exist')).toBe(
      'relation "users" does not exist'
    );
  });

  test('falls back when the error string is empty', () => {
    expect(queryErrorText('')).toBe('Query failed with no message from the server.');
    expect(queryErrorText('   ')).toBe('Query failed with no message from the server.');
    expect(queryErrorText(undefined)).toBe('Query failed with no message from the server.');
  });
});

describe('resultTabLabel', () => {
  test('numbers result sets from one', () => {
    expect(resultTabLabel(0)).toBe('Query 1 Results');
    expect(resultTabLabel(3)).toBe('Query 4 Results');
  });
});
