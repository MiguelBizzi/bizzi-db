import { describe, expect, test } from 'bun:test';
import { localizedHtml } from './localizedPages';
import { meta as enMeta } from '../src/locales/en/meta';
import { meta as ptBRMeta } from '../src/locales/pt-BR/meta';
import { meta as esMeta } from '../src/locales/es/meta';

const source = await Bun.file(new URL('../index.html', import.meta.url)).text();
const ORIGIN = 'https://example.test';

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
    expect(html).not.toContain('A local-first desktop client');
    const ld = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1]!;
    expect(JSON.parse(ld.replace('%APP_VERSION%', '1.0.0')).description).toBe(ptBRMeta.description);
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

  test('English output differs from the source only by the alternate links', () => {
    const html = localizedHtml(source, 'en', enMeta, ORIGIN);
    const withoutLinks = html.replace(/ {4}<link rel="alternate"[^\n]*\n/g, '');
    expect(withoutLinks).toBe(source);
  });
});
