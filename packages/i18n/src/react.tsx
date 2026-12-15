import { createContext, Fragment, useContext, useMemo, type ReactNode } from 'react';
import { createFormatters, type Formatters } from './format';
import type { Locale } from './locales';
import {
  createTranslator,
  type MessageKey,
  type Messages,
  type Params,
  type Translation,
  type Translator,
} from './translator';

export type RichComponents = Record<string, (chunk: string) => ReactNode>;

export type RichSegment = { text: string; tag?: string };

const TAGGED_CHUNK = /<(\w+)>(.*?)<\/\1>/gs;

// Tags do not nest; an unmatched or unknown tag stays plain text.
export function parseRich(message: string): RichSegment[] {
  const segments: RichSegment[] = [];
  let last = 0;
  for (const match of message.matchAll(TAGGED_CHUNK)) {
    if (match.index > last) segments.push({ text: message.slice(last, match.index) });
    segments.push({ tag: match[1], text: match[2] });
    last = match.index + match[0].length;
  }
  if (last < message.length) segments.push({ text: message.slice(last) });
  return segments;
}

export interface I18n<M> {
  locale: Locale;
  t: Translator<M>['t'];
  rich(key: MessageKey<M>, components: RichComponents, params?: Params): ReactNode[];
  format: Formatters;
  /** Like `format`, but English follows the system locale, as `toLocaleString()` always did. */
  systemFormat: Formatters;
}

export function createI18n<M extends Messages>(catalogs: Record<Locale, Translation<M>>) {
  const translators = new Map<Locale, Translator<M>>();
  const Context = createContext<I18n<M> | null>(null);

  function translatorFor(locale: Locale): Translator<M> {
    let translator = translators.get(locale);
    if (!translator) {
      translator = createTranslator<M>(locale, catalogs);
      translators.set(locale, translator);
    }
    return translator;
  }

  function I18nProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
    const value = useMemo<I18n<M>>(() => {
      const translator = translatorFor(locale);
      return {
        locale,
        t: translator.t,
        format: createFormatters(locale),
        systemFormat: createFormatters(locale, { englishUsesSystem: true }),
        rich: (key, components, params) =>
          parseRich(translator.raw(key, params)).map((segment, index) => {
            const render = segment.tag === undefined ? undefined : components[segment.tag];
            const text = translator.fill(segment.text, params);
            return <Fragment key={index}>{render ? render(text) : text}</Fragment>;
          }),
      };
    }, [locale]);
    return <Context.Provider value={value}>{children}</Context.Provider>;
  }

  function useI18n(): I18n<M> {
    const value = useContext(Context);
    if (!value) throw new Error('useI18n must be used inside I18nProvider');
    return value;
  }

  return { I18nProvider, useI18n, translatorFor };
}
