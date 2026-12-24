import { describe, expect, test } from 'bun:test';
import type { ColumnDefinition, TableSchema } from '../types';
import { translatorFor } from '../i18n';
import { analyzeQueryResult } from './queryResultTable';

function table(
  name: string,
  columns: ColumnDefinition[],
  extra: Partial<TableSchema> = {}
): TableSchema {
  return {
    id: `public.${name}`,
    name,
    schema: 'public',
    rowCount: 10,
    sizeMb: 0,
    tags: [],
    columns,
    indexes: [],
    createdAt: '',
    updatedAt: '',
    ...extra,
  };
}

const users = table('users', [
  { name: 'id', type: 'integer', isPrimary: true },
  { name: 'email', type: 'text' },
  { name: 'meta', type: 'jsonb' },
]);
const orders = table('orders', [
  { name: 'id', type: 'integer', isPrimary: true },
  { name: 'user_id', type: 'integer' },
]);
const tables = [users, orders];

const analyze = (query: string, columns: string[]) =>
  analyzeQueryResult({ query, columns }, tables);

describe('analyzeQueryResult editability', () => {
  test('plain select of one table with its primary key is editable', () => {
    const result = analyze('SELECT * FROM users LIMIT 50;', ['id', 'email', 'meta']);
    expect(result.editable).toBe(true);
    expect(result.sourceTable?.id).toBe('public.users');
    expect(result.table.id).toBe('public.users');
    expect(result.table.isView).toBeFalsy();
  });

  test('resolves schema-qualified and quoted names', () => {
    const result = analyze('select id, email from "public"."users" where id > 3', ['id', 'email']);
    expect(result.editable).toBe(true);
    expect(result.table.columns.map((c) => c.name)).toEqual(['id', 'email']);
  });

  test('accepts a table alias', () => {
    expect(analyze('SELECT u.id, u.email FROM users u ORDER BY 1', ['id', 'email']).editable).toBe(
      true
    );
    expect(
      analyze('SELECT id FROM users AS u WHERE u.id = 1', ['id']).editable
    ).toBe(true);
  });

  test('ignores keywords inside comments and string literals', () => {
    const sql = "-- join me\nSELECT id, email FROM users WHERE email = 'a join b from c'";
    expect(analyze(sql, ['id', 'email']).editable).toBe(true);
  });

  test.each([
    ['IN subquery', 'id IN (SELECT user_id FROM orders)'],
    ['EXISTS', 'EXISTS (SELECT 1 FROM orders o WHERE o.user_id = users.id)'],
    ['aggregate subquery', 'id = (SELECT max(user_id) FROM orders) ORDER BY id LIMIT 5'],
    ['subquery with a join', 'id IN (SELECT o.id FROM orders o JOIN users u ON u.id = o.user_id)'],
    ['set operation in a subquery', 'id IN (SELECT 1 UNION SELECT 2)'],
    ['EXTRACT', 'extract(year FROM created_at) = 2024'],
    ['IS DISTINCT FROM', "email IS DISTINCT FROM 'a'"],
    ['IS NOT DISTINCT FROM', 'email IS NOT DISTINCT FROM meta'],
    ['parenthesis in a quoted name', '"a(b" = 1 AND id IN (SELECT user_id FROM orders)'],
  ])('a WHERE condition only filters rows: %s', (_label, condition) => {
    expect(analyze(`SELECT * FROM users WHERE ${condition}`, ['id', 'email']).editable).toBe(true);
  });

  test.each([
    ['union', 'SELECT id FROM users WHERE id IN (1) UNION SELECT id FROM orders'],
    ['group by', 'SELECT id FROM users WHERE id IN (1) GROUP BY id'],
    ['comma join', 'SELECT users.id FROM users, orders WHERE users.id IN (1)'],
    ['nested where', 'SELECT id FROM (SELECT id FROM users WHERE id IN (1)) t'],
    ['union after a bracketed name', 'SELECT id FROM users WHERE [a(b] = 1 UNION SELECT id FROM orders'],
    ['union after an unbalanced parenthesis', 'SELECT id FROM users WHERE (id = 1 UNION SELECT id FROM orders'],
  ])('a WHERE condition does not hide a %s', (_label, sql) => {
    expect(analyze(sql, ['id']).editable).toBe(false);
  });

  test.each([
    ['backticks', 'SELECT * FROM `users`'],
    ['qualified backticks', 'SELECT `id`, `email` FROM `public`.`users` WHERE `id` = 1'],
    ['brackets', 'SELECT * FROM [users]'],
    ['qualified brackets', 'SELECT TOP 10 [id], [email] FROM [public].[users] AS [u] WHERE [id] = 1'],
    ['different case', 'SELECT * FROM [Users]'],
    ['keywords as column names', 'SELECT * FROM `users` WHERE `from` = 1 AND [union] = 2'],
  ])('resolves names quoted with %s', (_label, sql) => {
    const result = analyze(sql, ['id', 'email']);
    expect(result.editable).toBe(true);
    expect(result.sourceTable?.id).toBe('public.users');
  });

  test('unescapes doubled closing quotes in table names', () => {
    const odd = ['a`b', 'a]b'].map((name) =>
      table(name, [{ name: 'id', type: 'integer', isPrimary: true }])
    );
    const source = (query: string) =>
      analyzeQueryResult({ query, columns: ['id'] }, odd).sourceTable?.name;
    expect(source('SELECT id FROM `a``b`')).toBe('a`b');
    expect(source('SELECT id FROM [a]]b]')).toBe('a]b');
  });

  test.each([
    ['backtick join', 'SELECT `users`.`id` FROM `users` JOIN `orders` ON 1 = 1'],
    ['bracket comma join', 'SELECT [users].[id] FROM [users], [orders]'],
    ['cross-database name', 'SELECT id FROM [other].[public].[users]'],
  ])('read-only for a %s', (_label, sql) => {
    expect(analyze(sql, ['id']).editable).toBe(false);
  });

  test('read-only when the primary key column is not selected', () => {
    const result = analyze('SELECT email FROM users', ['email']);
    expect(result.editable).toBe(false);
    expect(result.readOnlyReason).toMatch(/primary key/i);
  });

  test.each([
    ['join', 'SELECT u.id FROM users u JOIN orders o ON o.user_id = u.id'],
    ['comma join', 'SELECT users.id FROM users, orders'],
    ['union', 'SELECT id FROM users UNION SELECT id FROM orders'],
    ['group by', 'SELECT id FROM users GROUP BY id'],
    ['distinct', 'SELECT DISTINCT id FROM users'],
    ['cte', 'WITH x AS (SELECT id FROM users) SELECT id FROM x'],
    ['subquery', 'SELECT id FROM (SELECT id FROM users) t'],
    ['window', 'SELECT id, row_number() OVER (ORDER BY id) FROM users'],
    ['aggregate', 'SELECT count(*) FROM users'],
  ])('read-only for %s', (_label, sql) => {
    const result = analyze(sql, ['id']);
    expect(result.editable).toBe(false);
    expect(result.readOnlyReason).toBeTruthy();
  });

  test('read-only for non-select statements', () => {
    expect(analyze('UPDATE users SET email = 1', ['id']).editable).toBe(false);
    expect(analyze('EXPLAIN SELECT id FROM users', ['id']).editable).toBe(false);
  });

  test('read-only when the table is unknown, a view, or has a composite key', () => {
    expect(analyze('SELECT id FROM ghosts', ['id']).editable).toBe(false);

    const view = table('v', [{ name: 'id', type: 'integer', isPrimary: true }], { isView: true });
    expect(analyzeQueryResult({ query: 'SELECT id FROM v', columns: ['id'] }, [view]).editable).toBe(
      false
    );

    const composite = table('m', [
      { name: 'a', type: 'integer', isPrimary: true },
      { name: 'b', type: 'integer', isPrimary: true },
    ]);
    expect(
      analyzeQueryResult({ query: 'SELECT a, b FROM m', columns: ['a', 'b'] }, [composite]).editable
    ).toBe(false);
  });

  test('read-only when the same table name exists in several schemas', () => {
    const a = table('t', [{ name: 'id', type: 'integer', isPrimary: true }], {
      id: 'a.t',
      schema: 'a',
    });
    const b = table('t', [{ name: 'id', type: 'integer', isPrimary: true }], {
      id: 'b.t',
      schema: 'b',
    });
    const ambiguous = analyzeQueryResult({ query: 'SELECT id FROM t', columns: ['id'] }, [a, b]);
    expect(ambiguous.editable).toBe(false);
    const qualified = analyzeQueryResult({ query: 'SELECT id FROM b.t', columns: ['id'] }, [a, b]);
    expect(qualified.editable).toBe(true);
    expect(qualified.table.id).toBe('b.t');
  });

  test('prefers the public schema for unqualified names', () => {
    const other = table('t', [{ name: 'id', type: 'integer', isPrimary: true }], {
      id: 'z.t',
      schema: 'z',
    });
    const pub = table('t', [{ name: 'id', type: 'integer', isPrimary: true }]);
    const result = analyzeQueryResult({ query: 'SELECT id FROM t', columns: ['id'] }, [other, pub]);
    expect(result.table.id).toBe('public.t');
  });

  test('read-only when result columns repeat', () => {
    expect(analyze('SELECT id, id FROM users', ['id', 'id']).editable).toBe(false);
  });
});

describe('analyzeQueryResult grid table', () => {
  test('maps result columns to source columns and marks the rest unknown', () => {
    const result = analyze('SELECT id, upper(email) AS shout FROM users', ['id', 'shout']);
    expect(result.table.columns).toEqual([
      { name: 'id', type: 'integer', isPrimary: true },
      { name: 'shout', type: 'unknown', isNullable: true },
    ]);
    expect(result.readOnlyColumns.has('shout')).toBe(true);
    expect(result.readOnlyColumns.has('id')).toBe(false);
  });

  test('read-only results are presented as a view so cell actions stay disabled', () => {
    const result = analyze('SELECT count(*) AS n FROM users', ['n']);
    expect(result.editable).toBe(false);
    expect(result.table.isView).toBe(true);
    expect(result.table.name).toBe('users');
  });

  test('keeps the source table name for exports even when read-only', () => {
    const result = analyze('SELECT u.id FROM users u JOIN orders o ON true', ['id']);
    expect(result.table.name).toBe('users');
    expect(result.sourceTable).toBeUndefined();
  });

  test('falls back to a generic name when no table can be inferred', () => {
    const result = analyze('SELECT 1 AS one', ['one']);
    expect(result.table.name).toBe('query_result');
    expect(result.editable).toBe(false);
  });

  test('row count reflects the result rows', () => {
    const result = analyzeQueryResult(
      { query: 'SELECT id FROM users', columns: ['id'], rows: [{ id: 1 }, { id: 2 }] },
      tables
    );
    expect(result.table.rowCount).toBe(2);
  });

  test('row count is the whole result when only one page is loaded', () => {
    const result = analyzeQueryResult(
      {
        query: 'SELECT id FROM users',
        columns: ['id'],
        rows: [{ id: 3 }, { id: 4 }],
        pageOffset: 2,
        totalRows: 90,
      },
      tables
    );
    expect(result.table.rowCount).toBe(90);
  });

  test('derives columns from the first row when the result has none', () => {
    const result = analyzeQueryResult(
      { query: 'SELECT id FROM users', rows: [{ id: 1 }] },
      tables
    );
    expect(result.table.columns.map((c) => c.name)).toEqual(['id']);
  });
});

describe('analyzeQueryResult with repeated columns', () => {
  test('each column reads its own key and keeps its type', () => {
    const result = analyzeQueryResult(
      {
        query: 'SELECT id, meta, meta, id FROM users',
        columns: ['id', 'meta', 'meta', 'id'],
        columnKeys: ['id', 'meta', 'meta (2)', 'id (2)'],
        rows: [{ id: 1, meta: {}, 'meta (2)': {}, 'id (2)': 1 }],
      },
      tables
    );
    expect(result.table.columns.map(({ name, type, isPrimary }) => [name, type, Boolean(isPrimary)])).toEqual([
      ['id', 'integer', true],
      ['meta', 'jsonb', false],
      ['meta (2)', 'jsonb', false],
      ['id (2)', 'integer', false],
    ]);
    expect(result.editable).toBe(false);
    expect(result.columnNames?.get('id (2)')).toBe('id');
  });

  test('distinct columns carry no separate names', () => {
    expect(analyze('SELECT id, email FROM users', ['id', 'email']).columnNames).toBeUndefined();
  });
});

describe('analyzeQueryResult read-only reasons', () => {
  const reason = (query: string, columns: string[], locale: 'en' | 'pt-BR' | 'es') =>
    analyzeQueryResult({ query, columns }, tables, translatorFor(locale).t).readOnlyReason;

  test('read in the reader language', () => {
    expect(reason('SELECT email FROM users', ['email'], 'en')).toBe(
      'Select the primary key column (id) to edit rows.'
    );
    expect(reason('SELECT email FROM users', ['email'], 'pt-BR')).toBe(
      'Selecione a coluna da chave primária (id) para editar as linhas.'
    );
    expect(reason('UPDATE users SET email = 1', ['id'], 'es')).toBe(
      'Solo se pueden editar consultas SELECT simples.'
    );
  });
});

describe('analyzeQueryResult on tables whose rows are read-only', () => {
  const objects = table('objects', [{ name: 'id', type: 'uuid', isPrimary: true }], {
    id: 'storage.objects',
    schema: 'storage',
    managed: true,
    rowsReadOnly: true,
  });
  const authUsers = table('users', [{ name: 'id', type: 'uuid', isPrimary: true }], {
    id: 'auth.users',
    schema: 'auth',
    managed: true,
  });

  test('a SELECT on one cannot be edited and says why', () => {
    const analysis = analyzeQueryResult(
      { query: 'SELECT * FROM storage.objects', columns: ['id'] },
      [objects],
    );
    expect(analysis.editable).toBe(false);
    expect(analysis.sourceTable).toBeUndefined();
    expect(analysis.readOnlyReason).toContain('does not change the stored files');
  });

  test('a managed table with writable rows stays editable', () => {
    const analysis = analyzeQueryResult({ query: 'SELECT * FROM auth.users', columns: ['id'] }, [authUsers]);
    expect(analysis.editable).toBe(true);
  });
});
