import { describe, expect, test } from 'bun:test';
import type { QueryErrorCategory, QueryErrorInfo, QueryExecutionResult } from '../types';
import { categoryLabel, errorExcerpt, errorFacts, queryErrorCopyText } from './queryError';
import { translatorFor } from '../i18n';

describe('categoryLabel', () => {
  test('names every category', () => {
    const expected: Record<QueryErrorCategory, string> = {
      syntax: 'Syntax error',
      reference: 'Reference error',
      constraint: 'Constraint violation',
      permission: 'Permission denied',
      connection: 'Connection error',
      timeout: 'Timeout',
      other: 'Error',
    };
    for (const [category, label] of Object.entries(expected)) {
      expect(categoryLabel(category as QueryErrorCategory)).toBe(label);
    }
  });
});

describe('errorExcerpt', () => {
  test('returns the offending line and caret column', () => {
    expect(errorExcerpt('SELECT 1\nFROM nope', { offset: 15, line: 2, column: 6 })).toEqual({
      lineNumber: 2,
      text: 'FROM nope',
      caretColumn: 6,
    });
  });

  test('strips carriage returns from CRLF queries', () => {
    expect(errorExcerpt('SELECT 1\r\nFROM nope', { offset: 16, line: 2, column: 6 })).toEqual({
      lineNumber: 2,
      text: 'FROM nope',
      caretColumn: 6,
    });
  });

  test('is null without a position or when the line does not exist', () => {
    expect(errorExcerpt('SELECT 1', undefined)).toBeNull();
    expect(errorExcerpt('SELECT 1', { offset: 5, line: 3, column: 1 })).toBeNull();
  });

  test('windows a long line around the caret', () => {
    const line = 'a'.repeat(2499) + 'X' + 'b'.repeat(2500);
    const excerpt = errorExcerpt(line, { offset: 2500, line: 1, column: 2500 });
    expect(excerpt).not.toBeNull();
    const { text, caretColumn } = excerpt!;
    expect(text.length).toBeLessThanOrEqual(122);
    expect(text.startsWith('…')).toBe(true);
    expect(text.endsWith('…')).toBe(true);
    expect(text[caretColumn - 1]).toBe('X');
  });

  test('does not add a leading ellipsis near the start of a long line', () => {
    const line = 'SELECT ' + 'x'.repeat(5000);
    const excerpt = errorExcerpt(line, { offset: 3, line: 1, column: 3 })!;
    expect(excerpt.text.startsWith('…')).toBe(false);
    expect(excerpt.text.endsWith('…')).toBe(true);
    expect(excerpt.caretColumn).toBe(3);
  });
});

describe('errorFacts', () => {
  test('lists present facts in a fixed order and skips empty ones', () => {
    const info: QueryErrorInfo = {
      category: 'constraint',
      message: 'duplicate key',
      hint: 'a hint',
      schema: 'public',
      table: 'users',
      column: 'email',
      constraint: 'users_email_key',
      detail: 'Key (email)=(a) already exists.',
    };
    expect(errorFacts(info)).toEqual([
      { label: 'Detail', value: 'Key (email)=(a) already exists.' },
      { label: 'Constraint', value: 'users_email_key' },
      { label: 'Table', value: 'users' },
      { label: 'Column', value: 'email' },
      { label: 'Schema', value: 'public' },
    ]);
    expect(errorFacts({ category: 'other', message: 'x', detail: '' })).toEqual([]);
  });
});

describe('queryErrorCopyText', () => {
  const base = { query: 'SELECT 1\nFROM nope', executionTimeMs: 3 } as QueryExecutionResult;

  test('falls back to the raw error without structured info', () => {
    expect(queryErrorCopyText({ ...base, error: ' boom ' })).toBe('boom');
    expect(queryErrorCopyText({ ...base })).toBe('Query failed with no message from the server.');
  });

  test('includes everything the card shows, in order', () => {
    const info: QueryErrorInfo = {
      category: 'reference',
      code: '42P01',
      message: 'relation "nope" does not exist',
      position: { offset: 15, line: 2, column: 6 },
      detail: 'some detail',
      table: 'nope',
      hint: 'check the name',
    } as QueryErrorInfo;
    expect(queryErrorCopyText({ ...base, errorInfo: info })).toBe(
      [
        'Reference error (42P01)',
        'relation "nope" does not exist',
        'Line 2, column 6',
        '2 │ FROM nope',
        '         ^',
        'Detail: some detail',
        'Table: nope',
        'Hint: check the name',
      ].join('\n')
    );
  });
});

describe('localized query errors', () => {
  const pt = translatorFor('pt-BR').t;

  test('names categories and facts', () => {
    expect(categoryLabel('syntax', pt)).toBe('Erro de sintaxe');
    expect(categoryLabel('other', translatorFor('es').t)).toBe('Error');
    expect(errorFacts({ category: 'constraint', message: 'x', table: 'users', hint: 'h' } as QueryErrorInfo, pt)).toEqual([
      { label: 'Tabela', value: 'users' },
    ]);
  });

  test('the clipboard text follows the locale', () => {
    const result = {
      query: 'SELECT 1\nFROM nope',
      error: 'boom',
      errorInfo: {
        category: 'reference',
        message: 'relation "nope" does not exist',
        position: { offset: 15, line: 2, column: 6 },
        hint: 'Check the name',
      },
    } as unknown as QueryExecutionResult;
    expect(queryErrorCopyText(result, pt).split('\n')).toEqual([
      'Erro de referência',
      'relation "nope" does not exist',
      'Linha 2, coluna 6',
      '2 │ FROM nope',
      `${' '.repeat(9)}^`,
      'Dica: Check the name',
    ]);
  });
});
