import { describe, expect, test } from 'bun:test';
import { sqlTokens } from './sqlTokens';

const texts = (sql: string) => sqlTokens(sql)?.map((token) => token.text) ?? null;

describe('sqlTokens', () => {
  test('keeps literals and quoted names whole and drops comments', () => {
    expect(texts("a 'it''s (' [b]]c] \"d e\" -- f\n/* g */ $$ h ( $$ (")).toEqual([
      'a',
      "'it''s ('",
      '[b]]c]',
      '"d e"',
      '$$',
      '(',
    ]);
  });

  test('gives up when a string never closes', () => {
    expect(texts("SELECT 'a")).toBeNull();
  });
});
