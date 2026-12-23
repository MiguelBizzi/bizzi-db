import { expect, test } from 'bun:test';
import { translatorFor } from './i18n';
import { COMPARISON_CHECKED, faq } from './lib/content';
import { injectApp, renderApp } from './prerender';

const LOCALES = ['en', 'pt-BR', 'es'] as const;
const SHELL = '<body><div id="root"></div></body>';

function escapeText(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#x27;');
}

function withGlobals(values: Record<string, unknown>, run: () => void) {
  const saved = Object.keys(values).map(
    (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
  );
  try {
    for (const [name, value] of Object.entries(values)) {
      Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
    }
    run();
  } finally {
    for (const [name, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
}

test.each(LOCALES)('renders the full page in %s', (locale) => {
  const { t } = translatorFor(locale);
  const html = renderApp(locale);
  expect(html.match(/<h1/g)).toHaveLength(1);
  for (const key of ['databases.title', 'features.title', 'architecture.title', 'faq.title'] as const) {
    expect(html).toContain(escapeText(t(key)));
  }
});

test('server HTML ignores browser state, so hydration matches', () => {
  const plain = renderApp('en');
  const cached = { at: Date.now(), release: { version: '99.0.0', publishedAt: null, live: true } };
  withGlobals(
    {
      navigator: { userAgent: 'Windows NT 10.0' },
      sessionStorage: { getItem: () => JSON.stringify(cached), setItem() {} },
    },
    () => expect(renderApp('en')).toBe(plain),
  );
});

test('injects markup verbatim', () => {
  expect(injectApp(SHELL, "<p>$& $' $$</p>")).toBe(`<body><div id="root"><p>$& $' $$</p></div></body>`);
});

test('refuses a shell without exactly one empty root', () => {
  expect(() => injectApp('<body></body>', 'x')).toThrow('root');
  expect(() => injectApp(SHELL + SHELL, 'x')).toThrow('root');
});

test.each(LOCALES)('every FAQ answer is in the HTML in %s', (locale) => {
  const html = renderApp(locale);
  const items = faq(translatorFor(locale).t);
  expect(items).toHaveLength(10);
  for (const { q, a } of items) {
    expect(html).toContain(escapeText(q));
    expect(html).toContain(escapeText(a));
  }
});

test('says it is open source and links the license', () => {
  const html = renderApp('en');
  expect(html).toContain('open-source');
  expect(html).toContain('href="https://github.com/MiguelBizzi/bizzi-db/blob/main/LICENSE"');
});

test('does not claim update checks are only manual', () => {
  expect(faq(translatorFor('en').t)[2]!.a).toContain('on launch and every six hours');
});

test.each(LOCALES)('compares clients in a real table in %s', (locale) => {
  const html = renderApp(locale);
  const start = html.indexOf('<section id="compare"');
  const section = html.slice(start, html.indexOf('</section>', start));
  expect(section.match(/<table/g)).toHaveLength(1);
  expect(section.match(/<th scope="row"/g)).toHaveLength(5);
  expect(section).toContain(`<time dateTime="${COMPARISON_CHECKED}"`);
  expect(section).not.toContain('nofollow');
});

test.each(LOCALES)('tells visitors in %s that visits are counted', (locale) => {
  const html = renderApp(locale);
  expect(html.slice(html.indexOf('<footer'))).toContain(escapeText(translatorFor(locale).t('nav.privacy')));
});
