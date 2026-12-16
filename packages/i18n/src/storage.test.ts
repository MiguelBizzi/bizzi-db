import { describe, expect, test } from 'bun:test';
import { LOCALE_STORAGE_KEY, loadStoredLocale, saveStoredLocale } from './storage';

function fakeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
  };
}

describe('locale storage', () => {
  test('round trips a locale', () => {
    const storage = fakeStorage();
    saveStoredLocale('pt-BR', storage);
    expect(loadStoredLocale(storage)).toBe('pt-BR');
  });

  test('uses the bizzi.locale key', () => {
    expect(LOCALE_STORAGE_KEY).toBe('bizzi.locale');
  });

  test('ignores unsupported and missing values', () => {
    expect(loadStoredLocale(fakeStorage({ [LOCALE_STORAGE_KEY]: 'de' }))).toBeNull();
    expect(loadStoredLocale(fakeStorage())).toBeNull();
  });

  test('swallows storage exceptions', () => {
    const throwing = {
      getItem: () => {
        throw new Error('locked down');
      },
      setItem: () => {
        throw new Error('locked down');
      },
    };
    expect(loadStoredLocale(throwing)).toBeNull();
    expect(() => saveStoredLocale('es', throwing)).not.toThrow();
  });
});
