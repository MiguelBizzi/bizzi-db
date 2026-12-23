import type { Locale } from '@db/i18n';
import type { Plugin } from 'vite';
import { meta as enMeta } from '../src/locales/en/meta';
import { meta as esMeta } from '../src/locales/es/meta';
import { meta as ptBRMeta } from '../src/locales/pt-BR/meta';
import { REDIRECT_SCRIPT } from './redirectScript';

export type PageMeta = { title: string; description: string };

const PAGE_META: Record<Locale, PageMeta> = { en: enMeta, 'pt-BR': ptBRMeta, es: esMeta };

// vite.config.ts is loaded by Node, which cannot resolve @db/i18n's extensionless TS imports, so this file
// imports only its types; the Records below stay exhaustive over Locale.
const DEFAULT_LOCALE: Locale = 'en';

export const PATHS: Record<Locale, string> = { en: '/', 'pt-BR': '/pt-BR/', es: '/es/' };

const OG_LOCALES: Record<Locale, string> = { en: 'en_US', 'pt-BR': 'pt_BR', es: 'es_419' };

const LOCALES = Object.keys(PATHS) as Locale[];

function escapeAttribute(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

// `<` is escaped so that text containing `</script>` cannot end the JSON-LD script.
function jsonString(value: string): string {
  return JSON.stringify(value).replaceAll('<', '\\u003c');
}

function pageTags(locale: Locale, origin: string): string {
  const url = `${origin}${PATHS[locale]}`;
  return [
    `    <link rel="canonical" href="${url}" />\n`,
    `    <meta property="og:url" content="${url}" />\n`,
    `    <meta property="og:locale" content="${OG_LOCALES[locale]}" />\n`,
  ].join('');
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

// split/join, not String.replace: translated text may contain `$&`, `$'` or `$$`, which replace() would interpret.
function replaceRequired(html: string, search: string, replacement: string, what: string): string {
  if (!html.includes(search)) {
    throw new Error(`localizedPages: could not find ${what} in index.html, so the localized pages would ship English text`);
  }
  return html.split(search).join(replacement);
}

// `html` is the English index.html; the English strings are located by value so the markup layout stays untouched.
// A string that is not found throws instead of shipping English metadata on a localized page.
export function localizedHtml(
  html: string,
  locale: Locale,
  meta: PageMeta,
  origin: string,
  verification = '',
): string {
  let out = html;
  if (locale === DEFAULT_LOCALE) {
    // After the charset, which must be within the first 1024 bytes.
    const charset = '    <meta charset="UTF-8" />\n';
    out = replaceRequired(out, charset, `${charset}    <script>${REDIRECT_SCRIPT}</script>\n`, 'the charset');
  } else {
    out = replaceRequired(out, '<html lang="en"', `<html lang="${locale}"`, 'the <html lang="en"> tag');
    out = replaceRequired(
      out,
      `"description": ${jsonString(enMeta.description)}`,
      `"description": ${jsonString(meta.description)}`,
      'the JSON-LD description',
    );
    out = replaceRequired(out, escapeAttribute(enMeta.title), escapeAttribute(meta.title), 'the page title');
    out = replaceRequired(
      out,
      escapeAttribute(enMeta.description),
      escapeAttribute(meta.description),
      'the meta description',
    );
  }
  out = replaceRequired(out, '%SITE_ORIGIN%', origin, 'the %SITE_ORIGIN% placeholder');
  const verificationTag = verification
    ? `    <meta name="google-site-verification" content="${escapeAttribute(verification)}" />\n`
    : '';
  const tags = `${verificationTag}${pageTags(locale, origin)}${alternateLinks(origin)}`;
  return replaceRequired(out, '  </head>', `${tags}  </head>`, 'the </head> insertion point');
}

// Without it the browser finds the font only after the stylesheet, and the text is drawn twice.
export function withFontPreload(html: string, files: readonly string[]): string {
  const font = files.find((file) => /geist-mono-latin-wght-normal-[\w-]+\.woff2$/.test(file));
  if (!font) throw new Error('localizedPages: the build emitted no Latin Geist Mono font to preload');
  const link = `    <link rel="preload" as="font" type="font/woff2" href="/${font}" crossorigin />\n`;
  return replaceRequired(html, '  </head>', `${link}  </head>`, 'the </head> insertion point');
}

// Vite emits one index.html; the other locales are rewritten copies of it served at /<locale>/.
export function localizedPages(origin: string, verification: string): Plugin {
  return {
    name: 'localized-pages',
    enforce: 'post',
    apply: 'build',
    generateBundle(_options, bundle) {
      const index = bundle['index.html'];
      if (!index || index.type !== 'asset' || typeof index.source !== 'string') {
        this.error('localizedPages: the build emitted no index.html asset to localize');
      }
      const source = index.source;
      for (const locale of LOCALES) {
        let html: string;
        try {
          html = localizedHtml(withFontPreload(source, Object.keys(bundle)), locale, PAGE_META[locale], origin, verification);
        } catch (error) {
          this.error(error instanceof Error ? error.message : String(error));
        }
        if (locale === DEFAULT_LOCALE) {
          index.source = html;
        } else {
          this.emitFile({ type: 'asset', fileName: `${locale}/index.html`, source: html });
        }
      }
    },
  };
}
