import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { brotliCompressSync } from 'node:zlib';
import { SUPPORTED_LOCALES } from '@db/i18n';
import { CHANGELOG } from '../src/lib/changelog';
import { SITE_ORIGIN } from '../src/lib/origin';
import { PATHS } from '../vite/localizedPages';
import { overBudget, pageIssues } from './pageIssues';
import { robotsTxt, sitemapXml } from './seoFiles';

// Bun 1.3.11 cannot load the production file of react-dom/server, and the development build renders the same HTML.
// React picks its build when it is first loaded, so this must run before the dynamic import.
process.env.NODE_ENV = 'development';
const { injectApp, renderApp } = await import('../src/prerender');

const DIST = join(import.meta.dir, '../dist');

const problems = SUPPORTED_LOCALES.flatMap((locale) => {
  const file = join(DIST, PATHS[locale], 'index.html');
  const html = injectApp(readFileSync(file, 'utf8'), renderApp(locale));
  writeFileSync(file, html);
  return pageIssues(html, { url: `${SITE_ORIGIN}${PATHS[locale]}`, lang: locale }).map(
    (issue) => `${PATHS[locale]}: ${issue}`,
  );
});

writeFileSync(join(DIST, 'robots.txt'), robotsTxt(SITE_ORIGIN));
// Every release changes the page (version and changelog), so its date is when the content last changed.
writeFileSync(join(DIST, 'sitemap.xml'), sitemapXml(SITE_ORIGIN, CHANGELOG[0]!.date));

const entry = readFileSync(join(DIST, 'index.html'), 'utf8').match(/<script type="module"[^>]* src="\/([^"]+)"/)?.[1];
if (!entry) throw new Error('prerender: the English page has no entry script');
const entrySize = overBudget(brotliCompressSync(readFileSync(join(DIST, entry))).length);
if (entrySize) problems.push(entrySize);

if (problems.length > 0) {
  console.error(`The built pages have search problems:\n${problems.map((problem) => `- ${problem}`).join('\n')}`);
  process.exit(1);
}
