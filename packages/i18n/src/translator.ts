import { DEFAULT_LOCALE, INTL_LOCALE, type Locale } from './locales';

export type PluralForms = {
  zero?: string;
  one?: string;
  two?: string;
  few?: string;
  many?: string;
  other: string;
};

export type Messages = { readonly [key: string]: string | PluralForms | Messages };

type IsPluralForms<V> = V extends { readonly other: string } ? true : false;

export type MessageKey<M> = {
  [K in keyof M & string]: M[K] extends string
    ? K
    : IsPluralForms<M[K]> extends true
      ? K
      : `${K}.${MessageKey<M[K]>}`;
}[keyof M & string];

export type Translation<M> = {
  -readonly [K in keyof M]: M[K] extends string
    ? string
    : IsPluralForms<M[K]> extends true
      ? PluralForms
      : Translation<M[K]>;
};

export type Params = Record<string, string | number>;

export interface Translator<M> {
  locale: Locale;
  t(key: MessageKey<M>, params?: Params): string;
  /** The plural-resolved template with placeholders untouched; the key when missing. */
  raw(key: MessageKey<M>, params?: Params): string;
  /** Substitutes placeholders in already-split text; never re-parses the result. */
  fill(text: string, params?: Params): string;
  has(key: string): boolean;
}

export const PLACEHOLDER_PATTERN = /\{(\w+)\}/g;

const pluralRules = new Map<Locale, Intl.PluralRules>();
const numberFormats = new Map<Locale, Intl.NumberFormat>();

function pluralRulesFor(locale: Locale): Intl.PluralRules {
  let rules = pluralRules.get(locale);
  if (!rules) {
    rules = new Intl.PluralRules(INTL_LOCALE[locale]);
    pluralRules.set(locale, rules);
  }
  return rules;
}

export function numberFormatFor(locale: Locale): Intl.NumberFormat {
  let format = numberFormats.get(locale);
  if (!format) {
    format = new Intl.NumberFormat(INTL_LOCALE[locale]);
    numberFormats.set(locale, format);
  }
  return format;
}

function lookup(catalog: unknown, key: string): string | PluralForms | undefined {
  let node: unknown = catalog;
  for (const part of key.split('.')) {
    if (typeof node !== 'object' || node === null) return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  if (typeof node === 'string') return node;
  if (typeof node === 'object' && node !== null && typeof (node as PluralForms).other === 'string') {
    return node as PluralForms;
  }
  return undefined;
}

function selectForm(forms: PluralForms, count: number, locale: Locale): string {
  if (count === 0 && forms.zero) return forms.zero;
  const category = pluralRulesFor(locale).select(count);
  return forms[category] ?? forms.other;
}

function interpolate(template: string, params: Params | undefined, locale: Locale): string {
  if (!params) return template;
  return template.replace(PLACEHOLDER_PATTERN, (placeholder, name: string) => {
    const value = params[name];
    if (value === undefined) return placeholder;
    return typeof value === 'number' ? numberFormatFor(locale).format(value) : String(value);
  });
}

function resolveMessage(
  catalog: unknown,
  key: string,
  params: Params | undefined,
  locale: Locale
): string | undefined {
  const entry = lookup(catalog, key);
  if (entry === undefined) return undefined;
  if (typeof entry === 'string') return entry === '' ? undefined : entry;
  const count = params?.count;
  const form = typeof count === 'number' ? selectForm(entry, count, locale) : entry.other;
  return form === '' ? undefined : form;
}

export function createTranslator<M extends Messages>(
  locale: Locale,
  catalogs: Record<Locale, Translation<M>>
): Translator<M> {
  function rawMessage(key: string, params?: Params): string {
    return (
      resolveMessage(catalogs[locale], key, params, locale) ??
      resolveMessage(catalogs[DEFAULT_LOCALE], key, params, DEFAULT_LOCALE) ??
      key
    );
  }

  return {
    locale,
    t(key, params) {
      return interpolate(rawMessage(key, params), params, locale);
    },
    raw: rawMessage,
    fill: (text, params) => interpolate(text, params, locale),
    has: (key) => lookup(catalogs[DEFAULT_LOCALE], key) !== undefined,
  };
}
