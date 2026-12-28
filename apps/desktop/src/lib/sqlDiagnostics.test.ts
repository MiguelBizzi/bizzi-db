import { describe, expect, test } from 'bun:test';
import { sqlDiagnostics } from './sqlDiagnostics';
import { translatorFor } from '../i18n';

describe('sqlDiagnostics', () => {
  test('flags unclosed quotes and dollar quotes as errors', () => {
    const quotes = sqlDiagnostics("SELECT 'oops");
    expect(quotes.some((d) => d.severity === 'error' && d.message.includes('quote'))).toBe(
      true
    );
    const dollars = sqlDiagnostics('SELECT $$oops');
    expect(dollars.some((d) => d.severity === 'error' && d.message.includes('dollar'))).toBe(
      true
    );
  });

  test('flags unbalanced parentheses as errors', () => {
    const diags = sqlDiagnostics('SELECT (1');
    expect(diags.some((d) => d.severity === 'error' && d.message.includes('parenthes'))).toBe(
      true
    );
  });

  test('does not warn on SELECT *', () => {
    expect(sqlDiagnostics('SELECT * FROM "analytics"."events";')).toEqual([]);
    expect(sqlDiagnostics('SELECT * FROM t')).toEqual([]);
  });

  test('warns on DML without WHERE', () => {
    expect(
      sqlDiagnostics('DELETE FROM t').some(
        (d) => d.severity === 'warning' && d.message.includes('WHERE')
      )
    ).toBe(true);
    expect(
      sqlDiagnostics('UPDATE t SET a = 1').some(
        (d) => d.severity === 'warning' && d.message.includes('WHERE')
      )
    ).toBe(true);
  });

  test('does not warn when WHERE is present', () => {
    expect(sqlDiagnostics('DELETE FROM t WHERE id = 1')).toEqual([]);
    expect(sqlDiagnostics('UPDATE t SET a = 1 WHERE id = 1')).toEqual([]);
  });
});

describe('sqlDiagnostics and comments', () => {
  test.each(['DELETE FROM t -- WHERE id = 1', 'DELETE FROM t /* WHERE */'])(
    'a WHERE inside a comment does not silence the warning: %s',
    (sql) => {
      expect(sqlDiagnostics(sql)).toEqual([
        { from: 0, to: 12, severity: 'warning', message: 'DELETE without WHERE' },
      ]);
    },
  );

  test('a WHERE after a comment counts', () => {
    expect(sqlDiagnostics('DELETE FROM t /* note */ WHERE id = 1')).toEqual([]);
  });

  test.each(['SELECT 1 -- (', 'SELECT 1 /* ( */'])('a parenthesis inside a comment is not unbalanced: %s', (sql) => {
    expect(sqlDiagnostics(sql)).toEqual([]);
  });

  test('quotes and parentheses inside a tagged dollar quote are text', () => {
    expect(sqlDiagnostics("$tag$ it's ( $tag$")).toEqual([]);
  });
});

describe('sqlDiagnostics with hash comments', () => {
  const mysql = { hashComments: true };

  test.each([
    ['DELETE', 'DELETE FROM t # WHERE id = 1'],
    ['UPDATE', 'UPDATE t SET a = 1 # WHERE id = 1'],
    ['DELETE', '# cleanup\nDELETE FROM t'],
  ])('%s still warns: %j', (keyword, sql) => {
    expect(sqlDiagnostics(sql, mysql).map((d) => d.message)).toEqual([`${keyword} without WHERE`]);
  });

  test.each(['DELETE FROM `a#b` WHERE id = 1', "DELETE FROM t WHERE a = '#'"])(
    'a # inside a name or a string is not a comment: %s',
    (sql) => {
      expect(sqlDiagnostics(sql, mysql)).toEqual([]);
    },
  );

  test.each(['SELECT (`a#b`)', 'SELECT `a(b`', 'SELECT (`a)b`)', 'SELECT (`a``#(b`)', 'SELECT `a\'b`, "c`d"'])(
    'a backtick name is text: %s',
    (sql) => {
      expect(sqlDiagnostics(sql, mysql)).toEqual([]);
    },
  );

  test.each([
    ['SELECT (`a)b`', 7, 'Unbalanced parentheses'],
    ['SELECT (`a``)`', 7, 'Unbalanced parentheses'],
    ['SELECT `a``', 7, 'Unclosed identifier quote'],
  ])('a delimiter left open around a backtick name is flagged: %s', (sql, from, message) => {
    expect(sqlDiagnostics(sql, mysql)).toEqual([{ from, to: sql.length, severity: 'error', message }]);
  });

  test('a backtick is not a quote when hash comments are off', () => {
    expect(sqlDiagnostics('SELECT 1 ` (').map((d) => d.message)).toEqual(['Unbalanced parentheses']);
    expect(sqlDiagnostics('SELECT 1 ` 2')).toEqual([]);
  });

  test('# is an operator when hash comments are off', () => {
    expect(sqlDiagnostics('UPDATE t SET a = a # 1 WHERE id = 1')).toEqual([]);
  });
});

describe('sqlDiagnostics localized', () => {
  test('messages follow the locale, SQL keywords stay', () => {
    const es = translatorFor('es').t;
    expect(sqlDiagnostics('delete from t', {}, es).map((d) => d.message)).toEqual(['DELETE sin WHERE']);
    expect(sqlDiagnostics("select 'a", {}, es).map((d) => d.message)).toEqual(['Comillas de cadena sin cerrar']);
  });
});
