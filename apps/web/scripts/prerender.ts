// Bun 1.3.11 cannot load the production file of react-dom/server, and the development build renders the same HTML.
// The import below is dynamic because React picks its build when it is first loaded.
process.env.NODE_ENV = 'development';

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SUPPORTED_LOCALES } from '@db/i18n';
import { pathForLocale } from '../src/lib/localeRoute';

const { injectApp, renderApp } = await import('../src/prerender');

const DIST = join(import.meta.dir, '../dist');

for (const locale of SUPPORTED_LOCALES) {
  const file = join(DIST, pathForLocale(locale), 'index.html');
  writeFileSync(file, injectApp(readFileSync(file, 'utf8'), renderApp(locale)));
}
