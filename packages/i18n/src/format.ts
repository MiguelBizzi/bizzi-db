import { INTL_LOCALE, type Locale } from './locales';
import { numberFormatFor } from './translator';

export interface Formatters {
  number(value: number, options?: Intl.NumberFormatOptions): string;
  date(value: Date | number, options?: Intl.DateTimeFormatOptions): string;
  time(value: Date | number, options?: Intl.DateTimeFormatOptions): string;
  /** How long ago or ahead `value` is, in its largest whole unit: "3 days ago". */
  relative(value: Date | number, now?: Date | number): string;
  list(items: readonly string[], type?: 'conjunction' | 'disjunction'): string;
}

export interface FormatterOptions {
  /** Under `en`, format with the system locale (`undefined` for Intl) as `toLocaleString()` did. */
  englishUsesSystem?: boolean;
}

const RELATIVE_UNITS = [
  ['year', 365 * 86_400],
  ['month', 30 * 86_400],
  ['day', 86_400],
  ['hour', 3_600],
  ['minute', 60],
] as const;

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
    relative: (value, now = Date.now()) => {
      const seconds = (Number(value) - Number(now)) / 1000;
      const [unit, size] = RELATIVE_UNITS.find(([, size]) => Math.abs(seconds) >= size) ?? ['second', 1];
      // Under a minute is "now", which `numeric: 'auto'` gives for 0.
      const amount = unit === 'second' ? 0 : Math.trunc(seconds / size);
      // "Last month" could be 30 days ago or 59.
      const numeric = unit === 'month' || unit === 'year' ? 'always' : 'auto';
      return new Intl.RelativeTimeFormat(tag, { numeric }).format(amount, unit);
    },
    list: (items, type = 'conjunction') => new Intl.ListFormat(tag, { type }).format(items),
  };
  store.set(locale, formatters);
  return formatters;
}
