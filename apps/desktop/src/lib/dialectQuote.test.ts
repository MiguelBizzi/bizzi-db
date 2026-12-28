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
});
