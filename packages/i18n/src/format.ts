import { INTL_LOCALE, type Locale } from './locales';
import { numberFormatFor } from './translator';

export interface Formatters {
  number(value: number, options?: Intl.NumberFormatOptions): string;
  date(value: Date | number, options?: Intl.DateTimeFormatOptions): string;
  time(value: Date | number, options?: Intl.DateTimeFormatOptions): string;
  list(items: readonly string[], type?: 'conjunction' | 'disjunction'): string;
}

export interface FormatterOptions {
  /** Under `en`, format with the system locale (`undefined` for Intl) as `toLocaleString()` did. */
  englishUsesSystem?: boolean;
}

const cache = new Map<Locale, Formatters>();
const systemCache = new Map<Locale, Formatters>();

export function createFormatters(locale: Locale, options: FormatterOptions = {}): Formatters {
  const system = options.englishUsesSystem === true && locale === 'en';
  const store = system ? systemCache : cache;
  const cached = store.get(locale);
  if (cached) return cached;
  const tag = system ? undefined : INTL_LOCALE[locale];
  const formatters: Formatters = {
    number: (value, options) =>
      (options || system ? new Intl.NumberFormat(tag, options) : numberFormatFor(locale)).format(value),
    date: (value, options) =>
      new Intl.DateTimeFormat(tag, options ?? { dateStyle: 'medium' }).format(value),
    time: (value, options) =>
      new Intl.DateTimeFormat(tag, options ?? { timeStyle: 'short' }).format(value),
    list: (items, type = 'conjunction') => new Intl.ListFormat(tag, { type }).format(items),
  };
  store.set(locale, formatters);
  return formatters;
}
