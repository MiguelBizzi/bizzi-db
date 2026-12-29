import { describe, expect, test } from 'bun:test';
import { skipGap, startsWithModuleHeader } from './moduleHeader';

describe('sqlserver module header', () => {
  test.each([
    'CREATE VIEW v AS SELECT 1',
    '\r\n  create or alter procedure p AS SELECT 1',
    'ALTER PROC p AS SELECT 1',
    ';CREATE PROC p AS SELECT 1',
    ' ; -- a\n;; CREATE VIEW v AS SELECT 1',
    '-- CREATE TABLE\n/* a /* b */ c */ CREATE /* d */ FUNCTION f() RETURNS int',
  ])('finds the header in %s', (sql) => {
    expect(startsWithModuleHeader(sql)).toBe(true);
  });

  test.each([
    '',
    'SELECT 1',
    'CREATE TABLE #t (id int)',
    'ALTER TABLE t ADD n int',
    'CREATE VIEWS',
    '-- CREATE VIEW v AS SELECT 1',
    "EXEC(N'CREATE VIEW v AS SELECT 1')",
    'CREATE',
  ])('leaves a body alone: %s', (sql) => {
    expect(startsWithModuleHeader(sql)).toBe(false);
  });

  test('stops at the end of an unclosed comment', () => {
    expect(skipGap('/* a', 0)).toBe(4);
    expect(skipGap('-- a', 0)).toBe(4);
  });
});
