import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { createI18n, parseRich } from './react';
import type { Translation } from './translator';

const en = {
  a: {
    hello: 'Hello, {name}',
    link: 'Read <link>the docs</link> first',
    unknown: 'See <b>this</b> and <i>that</i>',
    tagged: 'Drop <b>{name}</b> now',
    count: 'Has <b>{count}</b> rows',
    rows: { one: '{count} row', other: '{count} rows' },
  },
} as const;
type En = typeof en;

const es = {
  a: {
    hello: 'Hola, {name}',
    link: 'Lee <link>la documentación</link> primero',
    unknown: 'Mira <b>esto</b> y <i>eso</i>',
    tagged: 'Borrar <b>{name}</b> ya',
    count: 'Tiene <b>{count}</b> filas',
    rows: { one: '{count} fila', other: '{count} filas' },
  },
} satisfies Translation<En>;

const { I18nProvider, useI18n, translatorFor } = createI18n<En>({
  en,
  'pt-BR': en,
  es,
} as never);

describe('parseRich', () => {
  test('splits text and tagged chunks', () => {
    expect(parseRich('Read <link>the docs</link> first')).toEqual([
      { text: 'Read ' },
      { tag: 'link', text: 'the docs' },
      { text: ' first' },
    ]);
  });

  test('leaves plain text and stray angle brackets alone', () => {
    expect(parseRich('a < b > c')).toEqual([{ text: 'a < b > c' }]);
    expect(parseRich('')).toEqual([]);
  });
});

describe('createI18n', () => {
  test('translates in the provider locale', () => {
    function Probe() {
      return <p>{useI18n().t('a.hello', { name: 'Ana' })}</p>;
    }
    expect(
      renderToStaticMarkup(
        <I18nProvider locale="es">
          <Probe />
        </I18nProvider>
      )
    ).toBe('<p>Hola, Ana</p>');
  });

  test('rich renders components for tags', () => {
    function Probe() {
      const { rich } = useI18n();
      return <p>{rich('a.link', { link: (c) => <a href="#x">{c}</a> })}</p>;
    }
    expect(
      renderToStaticMarkup(
        <I18nProvider locale="en">
          <Probe />
        </I18nProvider>
      )
    ).toBe('<p>Read <a href="#x">the docs</a> first</p>');
  });

  test('rich renders unknown tags as their text and escapes params', () => {
    function Probe() {
      const { rich } = useI18n();
      return <p>{rich('a.unknown', { b: (c) => <strong>{c}</strong> })}</p>;
    }
    expect(
      renderToStaticMarkup(
        <I18nProvider locale="en">
          <Probe />
        </I18nProvider>
      )
    ).toBe('<p>See <strong>this</strong> and that</p>');

    function Escaped() {
      return <p>{useI18n().rich('a.hello', {}, { name: '<script>' })}</p>;
    }
    expect(
      renderToStaticMarkup(
        <I18nProvider locale="en">
          <Escaped />
        </I18nProvider>
      )
    ).toBe('<p>Hello, &lt;script&gt;</p>');
  });

  test('rich renders markup-like params verbatim as text', () => {
    const names = ['a<x>b</x>', '<b>', '</b>', '<unknown>', '<b>bold</b>', '{count}'];
    for (const name of names) {
      function Probe() {
        const { rich } = useI18n();
        return <p>{rich('a.tagged', { b: (c) => <strong>{c}</strong> }, { name })}</p>;
      }
      const escaped = name.replaceAll('<', '&lt;').replaceAll('>', '&gt;');
      expect(
        renderToStaticMarkup(
          <I18nProvider locale="en">
            <Probe />
          </I18nProvider>
        )
      ).toBe(`<p>Drop <strong>${escaped}</strong> now</p>`);
    }
  });

  test('rich formats numeric params inside tagged chunks', () => {
    function Probe() {
      const { rich } = useI18n();
      return <p>{rich('a.count', { b: (c) => <strong>{c}</strong> }, { count: 1234 })}</p>;
    }
    expect(
      renderToStaticMarkup(
        <I18nProvider locale="en">
          <Probe />
        </I18nProvider>
      )
    ).toBe('<p>Has <strong>1,234</strong> rows</p>');
  });

  test('exposes locale and formatters', () => {
    function Probe() {
      const { locale, format } = useI18n();
      return <p>{`${locale}:${format.number(1234.5)}`}</p>;
    }
    expect(
      renderToStaticMarkup(
        <I18nProvider locale="pt-BR">
          <Probe />
        </I18nProvider>
      )
    ).toBe('<p>pt-BR:1.234,5</p>');
  });

  test('translatorFor is memoized per locale', () => {
    expect(translatorFor('es')).toBe(translatorFor('es'));
    expect(translatorFor('es').t('a.hello', { name: 'x' })).toBe('Hola, x');
  });

  test('throws outside a provider', () => {
    function Probe() {
      useI18n();
      return null;
    }
    expect(() => renderToStaticMarkup(<Probe />)).toThrow('useI18n must be used inside I18nProvider');
  });
});
