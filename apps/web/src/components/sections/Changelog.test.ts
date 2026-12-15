import { describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Locale } from '@db/i18n';
import { I18nProvider } from '../../i18n';
import { FIRST_RELEASE_DATE } from '../../lib/changelog';
import { Changelog } from './Changelog';

function render(locale: Locale): string {
  return renderToStaticMarkup(createElement(I18nProvider, { locale, children: createElement(Changelog) }));
}

function firstReleaseDate(tag: string): string {
  return new Intl.DateTimeFormat(tag, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(FIRST_RELEASE_DATE));
}

describe('Changelog section', () => {
  test('English keeps the en-US date format and shows no release-notes note', () => {
    const html = render('en');
    expect(html).toContain(`Since ${firstReleaseDate('en-US')}`);
    expect(html).not.toContain('published in English');
  });

  test('Spanish formats dates with es-419 and says the notes are in English', () => {
    const html = render('es');
    expect(html).toContain(firstReleaseDate('es-419'));
    expect(html).toContain('Las notas de la versión se publican en inglés.');
  });

  test('Portuguese says the notes are in English', () => {
    const html = render('pt-BR');
    expect(html).toContain(firstReleaseDate('pt-BR'));
    expect(html).toContain('As notas de versão são publicadas em inglês.');
  });
});
