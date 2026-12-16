export const SUPPORTED_LOCALES = ['en', 'pt-BR', 'es'] as const;

export type Locale = (typeof SUPPORTED_LOCALES)[number];

export const DEFAULT_LOCALE: Locale = 'en';

export const LOCALE_LABELS: Record<Locale, string> = {
  en: 'English',
  'pt-BR': 'Português (Brasil)',
  es: 'Español',
};

// `format` uses these tags. English UI chrome goes through `systemFormat`, which uses the system locale as the old toLocaleString() calls did. es-419 is neutral Latin American Spanish.
export const INTL_LOCALE: Record<Locale, string> = {
  en: 'en-US',
  'pt-BR': 'pt-BR',
  es: 'es-419',
};

export function isLocale(value: unknown): value is Locale {
  return SUPPORTED_LOCALES.some((locale) => locale === value);
}
