import { describe, expect, test } from 'bun:test';
import { createFormatters } from './format';

describe('createFormatters', () => {
  test('formats numbers per locale', () => {
    expect(createFormatters('en').number(1234.5)).toBe('1,234.5');
    expect(createFormatters('pt-BR').number(1234.5)).toBe('1.234,5');
    expect(createFormatters('es').number(1234.5)).toBe('1,234.5');
  });

  test('formats number options', () => {
    expect(createFormatters('en').number(0.5, { style: 'percent' })).toBe('50%');
  });

  test('joins lists', () => {
    const items = ['a', 'b', 'c'];
    expect(createFormatters('en').list(items)).toBe('a, b, and c');
    expect(createFormatters('pt-BR').list(items)).toBe('a, b e c');
    expect(createFormatters('es').list(items)).toBe('a, b y c');
    expect(createFormatters('en').list(['a', 'b'], 'disjunction')).toBe('a or b');
  });

  test('formats dates and times', () => {
    const date = new Date(Date.UTC(2026, 10, 14, 15, 30));
    expect(createFormatters('en').date(date, { timeZone: 'UTC', dateStyle: 'medium' })).toBe(
      'Nov 14, 2026'
    );
    expect(createFormatters('en').time(date, { timeZone: 'UTC', timeStyle: 'short' })).toContain(
      '3:30'
    );
  });

  test('returns the same formatters for a locale', () => {
    expect(createFormatters('es')).toBe(createFormatters('es'));
  });

  test('system formatters follow the system locale under en only', () => {
    const system = createFormatters('en', { englishUsesSystem: true });
    expect(system.number(1234.5)).toBe((1234.5).toLocaleString());
    expect(system.time(new Date(0), { timeStyle: 'medium' })).toBe(
      new Intl.DateTimeFormat(undefined, { timeStyle: 'medium' }).format(new Date(0))
    );
    expect(createFormatters('pt-BR', { englishUsesSystem: true }).number(1234.5)).toBe(
      createFormatters('pt-BR').number(1234.5)
    );
    expect(createFormatters('pt-BR', { englishUsesSystem: true })).toBe(createFormatters('pt-BR'));
    expect(createFormatters('en', { englishUsesSystem: true })).toBe(system);
  });

  test('says how long ago a moment was', () => {
    const now = Date.UTC(2026, 11, 22, 12);
    const ago = (seconds: number, locale: 'en' | 'pt-BR' | 'es' = 'en') =>
      createFormatters(locale).relative(now - seconds * 1000, now);
    expect(ago(20)).toBe('now');
    expect(ago(119)).toBe('1 minute ago');
    expect(ago(5 * 3600)).toBe('5 hours ago');
    expect(ago(86_400)).toBe('yesterday');
    expect(ago(29 * 86_400)).toBe('29 days ago');
    expect(ago(41 * 86_400)).toBe('1 month ago');
    expect(ago(70 * 86_400)).toBe('2 months ago');
    expect(ago(800 * 86_400)).toBe('2 years ago');
    expect(ago(-3 * 86_400)).toBe('in 3 days');
    expect(ago(3 * 86_400, 'pt-BR')).toBe('há 3 dias');
    expect(ago(3 * 86_400, 'es')).toBe('hace 3 días');
  });
});
