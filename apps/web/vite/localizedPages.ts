import type { Locale } from '@db/i18n';
import type { Plugin } from 'vite';
import { meta as enMeta } from '../src/locales/en/meta';
import { meta as esMeta } from '../src/locales/es/meta';
import { meta as ptBRMeta } from '../src/locales/pt-BR/meta';

export type PageMeta = { title: string; description: string };

const PAGE_META: Record<Locale, PageMeta> = { en: enMeta, 'pt-BR': ptBRMeta, es: esMeta };

// vite.config.ts is loaded by Node, which cannot resolve @db/i18n's extensionless TS imports, so this file
// imports only its types; the Records below stay exhaustive over Locale.
const DEFAULT_LOCALE: Locale = 'en';

const PATHS: Record<Locale, string> = { en: '/', 'pt-BR': '/pt-BR/', es: '/es/' };

const LOCALES = Object.keys(PATHS) as Locale[];

function escapeAttribute(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function alternateLinks(origin: string): string {
  const entries = [
    ...LOCALES.map((locale) => ({ hreflang: locale, href: `${origin}${PATHS[locale]}` })),
    { hreflang: 'x-default', href: `${origin}${PATHS[DEFAULT_LOCALE]}` },
  ];
  return entries
    .map(({ hreflang, href }) => `    <link rel="alternate" hreflang="${hreflang}" href="${href}" />\n`)
    .join('');
}

// `html` is the English index.html; the English strings are located by value so the markup layout stays untouched.
export function localizedHtml(html: string, locale: Locale, meta: PageMeta, origin: string): string {
  let out = html;
  if (locale !== DEFAULT_LOCALE) {
    out = out
      .replace('<html lang="en"', `<html lang="${locale}"`)
      .replace(
        `"description": ${JSON.stringify(enMeta.description)}`,
        `"description": ${JSON.stringify(meta.description)}`,
      )
      .replaceAll(escapeAttribute(enMeta.title), escapeAttribute(meta.title))
      .replaceAll(escapeAttribute(enMeta.description), escapeAttribute(meta.description));
  }
  return out.replace('  </head>', `${alternateLinks(origin)}  </head>`);
}

// Vite emits one index.html; the other locales are rewritten copies of it served at /<locale>/.
export function localizedPages(origin: string): Plugin {
  return {
    name: 'localized-pages',
    enforce: 'post',
    apply: 'build',
    generateBundle(_options, bundle) {
      const index = bundle['index.html'];
      if (!index || index.type !== 'asset' || typeof index.source !== 'string') return;
      const source = index.source;
      for (const locale of LOCALES) {
        const html = localizedHtml(source, locale, PAGE_META[locale], origin);
        if (locale === DEFAULT_LOCALE) {
          index.source = html;
        } else {
          this.emitFile({ type: 'asset', fileName: `${locale}/index.html`, source: html });
        }
      }
    },
  };
}
