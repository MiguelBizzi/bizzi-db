import { expect, test } from 'bun:test';
import { robotsTxt, sitemapXml } from './seoFiles';

test('the sitemap lists every language with absolute URLs and its translations', () => {
  const xml = sitemapXml('https://x.test', '2026-12-22');
  expect([...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1])).toEqual([
    'https://x.test/',
    'https://x.test/pt-BR/',
    'https://x.test/es/',
  ]);
  expect(xml.match(/<lastmod>2026-12-22<\/lastmod>/g)).toHaveLength(3);
  expect(xml.match(/hreflang="x-default" href="https:\/\/x\.test\/"/g)).toHaveLength(3);
  expect(xml).not.toMatch(/changefreq|priority|(href="|<loc>)\//);
});

test('robots.txt allows everything and names the sitemap', () => {
  expect(robotsTxt('https://x.test')).toBe('User-agent: *\nAllow: /\n\nSitemap: https://x.test/sitemap.xml\n');
});
