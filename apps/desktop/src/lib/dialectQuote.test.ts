import { describe, expect, test } from 'bun:test';
import { ident, pagedSql } from './dialectQuote';

describe('ident', () => {
  test('quotes relational identifiers with the engine rule', () => {
    expect(ident('MySQL', 'a`b')).toBe('`a``b`');
  });

  test('ident quotes document field paths', () => {
    expect(ident('MongoDB', 'address.city')).toBe('"address.city"');
    expect(ident('MongoDB', 'we"ird')).toBe('"we""ird"');
  });
});

describe('pagedSql', () => {
  test('gives SQL Server an ORDER BY when the query has none', () => {
    expect(pagedSql('SQLServer', 'SELECT * FROM t', 10, 0)).toBe(
      'SELECT * FROM t ORDER BY (SELECT NULL) OFFSET 0 ROWS FETCH NEXT 10 ROWS ONLY',
    );
  });

  test("keeps the query's own ORDER BY", () => {
    expect(pagedSql('SQLServer', 'SELECT * FROM t order  by id', 10, 0)).toBe(
      'SELECT * FROM t order  by id OFFSET 0 ROWS FETCH NEXT 10 ROWS ONLY',
    );
  });

  test('adds no ORDER BY for PostgreSQL', () => {
    expect(pagedSql('PostgreSQL', 'SELECT * FROM t', 10, 0)).toBe('SELECT * FROM t LIMIT 10');
  });

  test.each([
    ['a string', "SELECT * FROM [t] WHERE [a] = 'order by'"],
    ['a line comment', 'SELECT * FROM t -- order by a\n'],
    ['a block comment', 'SELECT * FROM t /* order by a */'],
    ['a bracketed name', 'SELECT [order by] FROM t'],
    ['a quoted name', 'SELECT "order by" FROM t'],
    ['an OVER clause', 'SELECT ROW_NUMBER() OVER (ORDER BY a) AS n FROM t'],
    ['a subquery', 'SELECT * FROM (SELECT TOP 5 a FROM t ORDER BY a) AS s'],
    ['an ORDER BY of the outer query only in a comment', 'SELECT (SELECT TOP 1 a FROM u ORDER BY a) AS x FROM t /* order by x */'],
  ])('does not take the ORDER BY in %s for the ORDER BY of the query', (_, sql) => {
    expect(pagedSql('SQLServer', sql, 1, 0)).toBe(
      `${sql} ORDER BY (SELECT NULL) OFFSET 0 ROWS FETCH NEXT 1 ROWS ONLY`,
    );
  });

  test.each([
    "SELECT * FROM t WHERE a = 'it''s (' ORDER BY a",
    'SELECT [a)], (SELECT 1) AS b FROM t ORDER\n/* by name */\nBY a',
    'SELECT ROW_NUMBER() OVER (ORDER BY a) AS n FROM t ORDER BY n',
  ])('finds the ORDER BY of the query: %j', (sql) => {
    expect(pagedSql('SQLServer', sql, 1, 0)).toBe(`${sql} OFFSET 0 ROWS FETCH NEXT 1 ROWS ONLY`);
  });
});
