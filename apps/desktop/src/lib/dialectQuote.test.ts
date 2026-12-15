import { describe, expect, test } from 'bun:test';
import { ident } from './dialectQuote';

describe('ident', () => {
  test('quotes relational identifiers with the engine rule', () => {
    expect(ident('MySQL', 'a`b')).toBe('`a``b`');
  });

  test('ident quotes document field paths', () => {
    expect(ident('MongoDB', 'address.city')).toBe('"address.city"');
    expect(ident('MongoDB', 'we"ird')).toBe('"we""ird"');
  });
});
