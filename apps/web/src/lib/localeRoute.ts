import { DEFAULT_LOCALE, SUPPORTED_LOCALES, matchLocale, type Locale } from '@db/i18n';

export type LocalePath = '/' | '/pt-BR/' | '/es/';

const ROUTED = SUPPORTED_LOCALES.filter((locale) => locale !== DEFAULT_LOCALE);

export function localeFromPath(pathname: string): Locale | null {
  const segment = pathname.split('/')[1]?.toLowerCase();
  return ROUTED.find((locale) => locale.toLowerCase() === segment) ?? null;
}

export function pathForLocale(locale: Locale): LocalePath {
  switch (locale) {
    case 'pt-BR':
      return '/pt-BR/';
    case 'es':
      return '/es/';
    default:
      return '/';
  }
}

export function rootRedirect(opts: {
  pathname: string;
  stored: Locale | null;
  languages: readonly string[];
}): string | null {
  if (opts.pathname !== '/') return null;
  const locale = opts.stored ?? matchLocale(opts.languages) ?? DEFAULT_LOCALE;
  return locale === DEFAULT_LOCALE ? null : pathForLocale(locale);
}
