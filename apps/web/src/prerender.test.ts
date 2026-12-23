import { expect, test } from 'bun:test';
import { translatorFor } from './i18n';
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
