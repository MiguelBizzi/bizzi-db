import { describe, expect, test } from 'bun:test';
import { localizedHtml, withFontPreload } from './localizedPages';
import { REDIRECT_SCRIPT } from './redirectScript';
import { meta as enMeta } from '../src/locales/en/meta';
import { meta as ptBRMeta } from '../src/locales/pt-BR/meta';
import { meta as esMeta } from '../src/locales/es/meta';

const source = await Bun.file(new URL('../index.html', import.meta.url)).text();
const ORIGIN = 'https://example.test';

type JsonLdNode = Record<string, unknown>;

function jsonLd(html: string): { '@graph': JsonLdNode[] } {
  const scripts = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  expect(scripts).toHaveLength(1);
  return JSON.parse(scripts[0]![1]!);
}

function appNode(html: string): JsonLdNode {
  return jsonLd(html)['@graph'].find((node) => node['@type'] === 'SoftwareApplication')!;
}

function hreflangs(html: string): string[] {
  return [...html.matchAll(/hreflang="([^"]+)" href="([^"]+)"/g)].map((m) => `${m[1]} ${m[2]}`);
}

describe('localizedHtml', () => {
  test('localizes the language, title, social tags and JSON-LD', () => {
    const html = localizedHtml(source, 'pt-BR', ptBRMeta, ORIGIN);
    expect(html).toContain('<html lang="pt-BR" class="dark">');
    expect(html).toContain(`<title>${ptBRMeta.title}</title>`);
    expect(html).toContain(`property="og:title"\n      content="${ptBRMeta.title}"`);
    expect(html).toContain(`name="twitter:title"\n      content="${ptBRMeta.title}"`);
    expect(html).toContain(`content="${ptBRMeta.description}"`);
    expect(html).not.toContain(enMeta.description);
    expect(html).toContain('<meta property="og:locale" content="pt_BR" />');
    expect(appNode(html).description).toBe(ptBRMeta.description);
  });

  test('links all alternates plus x-default on every page', () => {
    const expected = [
      `en ${ORIGIN}/`,
      `pt-BR ${ORIGIN}/pt-BR/`,
      `es ${ORIGIN}/es/`,
      `x-default ${ORIGIN}/`,
    ];
    expect(hreflangs(localizedHtml(source, 'pt-BR', ptBRMeta, ORIGIN))).toEqual(expected);
    expect(hreflangs(localizedHtml(source, 'es', esMeta, ORIGIN))).toEqual(expected);
    expect(hreflangs(localizedHtml(source, 'en', enMeta, ORIGIN))).toEqual(expected);
  });

  test('English output differs from the source only by the origin and the per-page tags', () => {
    const html = localizedHtml(source, 'en', enMeta, ORIGIN);
    const withoutTags = html.replace(
      / {4}<(?:link rel="(?:alternate|canonical)"|meta property="og:(?:url|locale)")[^\n]*\n/g,
      '',
    );
    expect(withoutTags.replace(`    <script>${REDIRECT_SCRIPT}</script>\n`, '')).toBe(source.replaceAll('%SITE_ORIGIN%', ORIGIN));
  });

  test.each([
    ['en', enMeta, '/', 'en_US'],
    ['pt-BR', ptBRMeta, '/pt-BR/', 'pt_BR'],
    ['es', esMeta, '/es/', 'es_419'],
  ] as const)('gives %s its own canonical, og:url and og:locale', (locale, meta, path, ogLocale) => {
    const html = localizedHtml(source, locale, meta, ORIGIN);
    expect(html.match(/rel="canonical"/g)).toHaveLength(1);
    expect(html).toContain(`<link rel="canonical" href="${ORIGIN}${path}" />`);
    expect(html).toContain(`<meta property="og:url" content="${ORIGIN}${path}" />`);
    expect(html).toContain(`<meta property="og:locale" content="${ogLocale}" />`);
  });

  test('chooses the language before the styles and only on the English page', () => {
    const script = `<script>${REDIRECT_SCRIPT}</script>`;
    const en = localizedHtml(source, 'en', enMeta, ORIGIN);
    expect(en.indexOf(script)).toBeGreaterThan(0);
    expect(en.indexOf(script)).toBeLessThan(en.indexOf('<link'));
    expect(localizedHtml(source, 'es', esMeta, ORIGIN)).not.toContain(script);
  });

  test('adds the Search Console tag only when there is a token', () => {
    const tag = '<meta name="google-site-verification" content="abc" />';
    expect(localizedHtml(source, 'en', enMeta, ORIGIN, 'abc').split(tag)).toHaveLength(2);
    expect(localizedHtml(source, 'en', enMeta, ORIGIN, '')).not.toContain('google-site-verification');
  });

  test('describes the site and the app in one JSON-LD graph', () => {
    const graph = jsonLd(localizedHtml(source, 'es', esMeta, ORIGIN))['@graph'];
    expect(graph.find((node) => node['@type'] === 'WebSite')).toMatchObject({
      name: 'Bizzi DB',
      alternateName: 'BizziDB',
      url: `${ORIGIN}/`,
    });
    expect(graph.find((node) => node['@type'] === 'SoftwareApplication')).toMatchObject({
      url: `${ORIGIN}/`,
      description: esMeta.description,
      license: 'https://opensource.org/license/mit',
      sameAs: ['https://github.com/MiguelBizzi/bizzi-db'],
      isAccessibleForFree: true,
    });
    expect(JSON.stringify(graph)).not.toMatch(/aggregateRating|"review"|FAQPage/);
  });
});

describe('localizedHtml with unusual text', () => {
  test('inserts translated text containing $ replacement patterns verbatim', () => {
    const meta = { title: "Costs $& more $' than $$ $`", description: "Save $& and $' on $$ and $`" };
    const html = localizedHtml(source, 'es', meta, ORIGIN);
    expect(html).toContain("<title>Costs $&amp; more $' than $$ $`</title>");
    expect(html).toContain('content="Save $&amp; and $\' on $$ and $`"');
    expect(appNode(html).description).toBe(meta.description);
  });

  test('keeps a description containing </script> inside the JSON-LD', () => {
    const meta = { title: 'T', description: 'Ends </script><script>alert(1)</script> here' };
    const html = localizedHtml(source, 'es', meta, ORIGIN);
    expect(appNode(html).description).toBe(meta.description);
    expect(html).not.toContain('<script>alert');
  });

  test('inserts an origin containing $ patterns verbatim', () => {
    const html = localizedHtml(source, 'en', enMeta, "https://a$&b.test");
    expect(hreflangs(html)[0]).toBe('en https://a$&b.test/');
  });

  test('throws when an expected anchor is missing', () => {
    expect(() => localizedHtml(source.replace('<html lang="en"', '<html'), 'es', esMeta, ORIGIN)).toThrow('<html lang');
    expect(() => localizedHtml(source.replaceAll(enMeta.description, 'x'), 'es', esMeta, ORIGIN)).toThrow('description');
    expect(() => localizedHtml(source.replace('  </head>', '</head>'), 'en', enMeta, ORIGIN)).toThrow('</head>');
  });
});

describe('withFontPreload', () => {
  test('preloads only the Latin body font', () => {
    const html = withFontPreload(source, [
      'assets/geist-mono-latin-ext-wght-normal-a.woff2',
      'assets/geist-mono-latin-wght-normal-B_-1.woff2',
      'assets/jetbrains-mono-latin-wght-normal-c.woff2',
    ]);
    expect(html.match(/rel="preload"[^>]*/g)).toEqual([
      'rel="preload" as="font" type="font/woff2" href="/assets/geist-mono-latin-wght-normal-B_-1.woff2" crossorigin /',
    ]);
  });

  test('throws when the font was not emitted', () => {
    expect(() => withFontPreload(source, ['assets/index.js'])).toThrow('Geist Mono');
  });
});
