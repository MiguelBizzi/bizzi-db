import { describe, expect, test } from 'bun:test';
import { createTranslator, type Translation } from './translator';

const en = {
  a: {
    hello: 'Hello, {name}',
    rows: { one: '{count} row', other: '{count} rows' },
  },
  onlyEn: 'Only English',
} as const;

type En = typeof en;

const ptBR = {
  a: {
    hello: 'Olá, {name}',
    rows: { zero: 'Nenhuma linha', one: '{count} linha', other: '{count} linhas' },
  },
  onlyEn: '',
} satisfies Translation<En>;

const es = {
  a: {
    hello: 'Hola, {name}',
    rows: { one: '{count} fila', other: '{count} filas' },
  },
  onlyEn: 'Solo inglés',
} satisfies Translation<En>;

const catalogs = { en, 'pt-BR': ptBR, es };
const tr = (locale: 'en' | 'pt-BR' | 'es') => createTranslator<En>(locale, catalogs);

describe('createTranslator', () => {
  test('interpolates params', () => {
    expect(tr('pt-BR').t('a.hello', { name: 'Ana' })).toBe('Olá, Ana');
  });

  test('pt-BR uses the zero form, then one, then other with a formatted count', () => {
    const { t } = tr('pt-BR');
    expect(t('a.rows', { count: 0 })).toBe('Nenhuma linha');
    expect(t('a.rows', { count: 1 })).toBe('1 linha');
    expect(t('a.rows', { count: 1234 })).toBe('1.234 linhas');
  });

  test('falls back to other when the catalog lacks the selected form', () => {
    expect(tr('pt-BR').t('a.rows', { count: 1_000_000 })).toBe('1.000.000 linhas');
  });

  test('English and Spanish read zero as a plain count', () => {
    expect(tr('en').t('a.rows', { count: 1234 })).toBe('1,234 rows');
    expect(tr('en').t('a.rows', { count: 0 })).toBe('0 rows');
    expect(tr('es').t('a.rows', { count: 0 })).toBe('0 filas');
  });

  test('an empty leaf falls back to English', () => {
    expect(tr('pt-BR').t('onlyEn')).toBe('Only English');
  });

  test('a missing leaf falls back to English', () => {
    const partial = { en, 'pt-BR': { a: ptBR.a } as unknown as Translation<En>, es };
    expect(createTranslator<En>('pt-BR', partial).t('onlyEn')).toBe('Only English');
  });

  test('an unknown key returns the key', () => {
    const { t } = tr('en');
    expect((t as (key: string) => string)('nope.missing')).toBe('nope.missing');
  });

  test('a placeholder without a param stays literal', () => {
    expect(tr('en').t('a.hello')).toBe('Hello, {name}');
  });

  test('has reports known keys only', () => {
    const translator = tr('en');
    expect(translator.has('a.hello')).toBe(true);
    expect(translator.has('nope')).toBe(false);
  });

  test('exposes the locale', () => {
    expect(tr('es').locale).toBe('es');
  });
});
