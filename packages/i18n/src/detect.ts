import { DEFAULT_LOCALE, isLocale, type Locale } from './locales';
import { loadStoredLocale } from './storage';

const BY_PRIMARY_SUBTAG: Record<string, Locale> = {
  en: 'en',
  pt: 'pt-BR',
  es: 'es',
};

export function matchLocale(tags: readonly string[]): Locale | null {
  for (const tag of tags) {
    const primary = tag.split('-')[0]?.toLowerCase() ?? '';
    const match = BY_PRIMARY_SUBTAG[primary];
    if (match) return match;
  }
  return null;
}

export function resolveLocale(opts: {
  requested?: unknown;
  stored?: unknown;
  preferred?: readonly string[];
}): Locale {
  if (isLocale(opts.requested)) return opts.requested;
  if (isLocale(opts.stored)) return opts.stored;
  return matchLocale(opts.preferred ?? []) ?? DEFAULT_LOCALE;
}

export function detectLocale(opts: { requested?: unknown } = {}): Locale {
  const preferred = typeof navigator === 'undefined' ? [] : (navigator.languages ?? []);
  return resolveLocale({ requested: opts.requested, stored: loadStoredLocale(), preferred });
}
