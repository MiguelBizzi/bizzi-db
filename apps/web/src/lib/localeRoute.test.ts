import { describe, expect, test } from 'bun:test';
import { localeFromPath, pathForLocale, rootRedirect } from './localeRoute';

describe('localeFromPath', () => {
  test('reads the locale from the first path segment', () => {
    expect(localeFromPath('/pt-BR')).toBe('pt-BR');
    expect(localeFromPath('/pt-BR/')).toBe('pt-BR');
    expect(localeFromPath('/pt-br/x')).toBe('pt-BR');
    expect(localeFromPath('/es/')).toBe('es');
  });

  test('returns null for the root and unsupported prefixes', () => {
    expect(localeFromPath('/')).toBeNull();
    expect(localeFromPath('/fr/')).toBeNull();
    expect(localeFromPath('/en/')).toBeNull();
    expect(localeFromPath('/pt-BRx/')).toBeNull();
  });
});

describe('pathForLocale', () => {
  test('maps each locale to its page', () => {
    expect(pathForLocale('en')).toBe('/');
    expect(pathForLocale('pt-BR')).toBe('/pt-BR/');
    expect(pathForLocale('es')).toBe('/es/');
  });
});

describe('rootRedirect', () => {
  test('keeps English users on the root', () => {
    expect(rootRedirect({ pathname: '/', stored: 'en', languages: ['pt-BR'] })).toBeNull();
    expect(rootRedirect({ pathname: '/', stored: null, languages: ['en-US'] })).toBeNull();
    expect(rootRedirect({ pathname: '/', stored: null, languages: ['fr'] })).toBeNull();
  });

  test('sends the stored or browser locale to its page', () => {
    expect(rootRedirect({ pathname: '/', stored: null, languages: ['es-AR'] })).toBe('/es/');
    expect(rootRedirect({ pathname: '/', stored: 'pt-BR', languages: ['en'] })).toBe('/pt-BR/');
  });

  test('never redirects away from a localized page', () => {
    expect(rootRedirect({ pathname: '/es/', stored: 'pt-BR', languages: [] })).toBeNull();
  });
});
