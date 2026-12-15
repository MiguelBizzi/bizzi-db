import { describe, expect, test } from 'bun:test';
import { matchLocale, resolveLocale } from './detect';

describe('matchLocale', () => {
  test('maps the primary subtag to a supported locale', () => {
    expect(matchLocale(['pt-PT'])).toBe('pt-BR');
    expect(matchLocale(['es-MX'])).toBe('es');
    expect(matchLocale(['ES'])).toBe('es');
    expect(matchLocale(['en-GB'])).toBe('en');
  });

  test('skips unsupported tags and returns the first match', () => {
    expect(matchLocale(['fr-FR', 'es-AR'])).toBe('es');
  });

  test('returns null when nothing matches', () => {
    expect(matchLocale(['fr'])).toBeNull();
    expect(matchLocale([])).toBeNull();
  });

  test('ignores inherited object keys', () => {
    expect(matchLocale(['constructor'])).toBeNull();
    expect(matchLocale(['__proto__'])).toBeNull();
  });
});

describe('resolveLocale', () => {
  test('an explicit request wins over storage and browser languages', () => {
    expect(resolveLocale({ requested: 'es', stored: 'pt-BR', preferred: ['en'] })).toBe('es');
  });

  test('stored choice wins over browser languages', () => {
    expect(resolveLocale({ stored: 'pt-BR', preferred: ['es'] })).toBe('pt-BR');
  });

  test('an unsupported stored value falls through to browser languages', () => {
    expect(resolveLocale({ stored: 'fr', preferred: ['es-CO'] })).toBe('es');
  });

  test('falls back to English', () => {
    expect(resolveLocale({ stored: 'null' })).toBe('en');
    expect(resolveLocale({})).toBe('en');
    expect(resolveLocale({ stored: 'constructor', preferred: ['__proto__'] })).toBe('en');
  });
});
