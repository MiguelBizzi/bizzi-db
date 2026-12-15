import { describe, expect, test } from 'bun:test';
import { initialLocale } from './localePreference';

function fakeStorage(values: Record<string, string>) {
  return { getItem: (key: string) => values[key] ?? null, setItem: () => {} };
}

describe('initialLocale', () => {
  test('follows the system language when nothing is stored', () => {
    expect(initialLocale(fakeStorage({}), ['pt-BR'])).toBe('pt-BR');
    expect(initialLocale(fakeStorage({}), ['es-MX', 'en'])).toBe('es');
  });

  test('prefers the stored choice over the system language', () => {
    expect(initialLocale(fakeStorage({ 'bizzi.locale': 'en' }), ['es'])).toBe('en');
  });

  test('ignores a stored value that is not a supported locale', () => {
    expect(initialLocale(fakeStorage({ 'bizzi.locale': 'fr' }), ['pt'])).toBe('pt-BR');
  });

  test('falls back to English when storage throws and the language is unsupported', () => {
    const throwing = {
      getItem: () => {
        throw new Error('locked down');
      },
      setItem: () => {},
    };
    expect(initialLocale(throwing, ['de'])).toBe('en');
  });
});
