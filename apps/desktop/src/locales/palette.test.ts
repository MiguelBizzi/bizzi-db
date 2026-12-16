import { describe, expect, test } from 'bun:test';
import { tEn } from '../i18n';

describe('palette section counts', () => {
  test('a plain string count keeps English output free of thousands separators', () => {
    expect(tEn('palette.sections.tables', { count: String(1234) })).toBe('Tables & Views (1234)');
  });
});
