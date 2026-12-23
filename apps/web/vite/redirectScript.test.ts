import { expect, test } from 'bun:test';
import vm from 'node:vm';
import { LOCALE_STORAGE_KEY, loadStoredLocale } from '@db/i18n';
import { rootRedirect } from '../src/lib/localeRoute';
import { REDIRECT_SCRIPT } from './redirectScript';

type Visit = {
  pathname?: string;
  search?: string;
  hash?: string;
  languages?: string[];
  getItem?: (key: string) => string | null;
};

function run({ pathname = '/', search = '', hash = '', languages = [], getItem = () => null }: Visit) {
  let target: string | null = null;
  const style = { visibility: '' };
  vm.runInNewContext(REDIRECT_SCRIPT, {
    location: { pathname, search, hash, replace: (url: string) => (target = url) },
    navigator: { languages },
    localStorage: { getItem },
    document: { documentElement: { style } },
  });
  return { target: target as string | null, hidden: style.visibility === 'hidden' };
}

test('redirects exactly as the app does', () => {
  for (const pathname of ['/', '/es/']) {
    for (const stored of [null, 'en', 'pt-BR', 'es', 'xx', 'constructor']) {
      for (const languages of [[], ['en-US'], ['pt-PT'], ['PT-br'], ['es-MX', 'en'], ['fr', 'es'], ['constructor']]) {
        const getItem = (key: string) => (key === LOCALE_STORAGE_KEY ? stored : null);
        const expected = rootRedirect({ pathname, stored: loadStoredLocale({ getItem }), languages });
        const visit = JSON.stringify({ pathname, stored, languages });
        expect([visit, run({ pathname, languages, getItem }).target]).toEqual([visit, expected]);
      }
    }
  }
});

test('keeps the query and hash', () => {
  expect(run({ search: '?a=1', hash: '#faq', languages: ['es'] }).target).toBe('/es/?a=1#faq');
});

test('falls back to the browser languages when storage is blocked', () => {
  const getItem = () => {
    throw new Error('SecurityError');
  };
  expect(run({ languages: ['pt-BR'], getItem }).target).toBe('/pt-BR/');
});

test('hides the English page only while leaving it', () => {
  expect(run({ languages: ['es'] }).hidden).toBe(true);
  expect(run({ languages: ['en'] }).hidden).toBe(false);
});
