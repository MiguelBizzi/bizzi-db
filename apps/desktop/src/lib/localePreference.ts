import { useSyncExternalStore } from 'react';
import { loadStoredLocale, resolveLocale, saveStoredLocale, type Locale } from '@db/i18n';

type LocaleStorage = Pick<Storage, 'getItem'>;

function systemLanguages(): readonly string[] {
  return typeof navigator === 'undefined' ? [] : (navigator.languages ?? []);
}

export function initialLocale(
  storage?: LocaleStorage,
  languages: readonly string[] = systemLanguages()
): Locale {
  return resolveLocale({ stored: loadStoredLocale(storage), preferred: languages });
}

function applyDocumentLanguage(locale: Locale): void {
  if (typeof document !== 'undefined') document.documentElement.lang = locale;
}

let current = initialLocale();
applyDocumentLanguage(current);
const listeners = new Set<() => void>();

export function getLocalePreference(): Locale {
  return current;
}

export function setLocalePreference(next: Locale): void {
  current = next;
  saveStoredLocale(next);
  applyDocumentLanguage(next);
  listeners.forEach((listener) => listener());
}

export function subscribeLocalePreference(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useLocalePreference(): [Locale, (next: Locale) => void] {
  const locale = useSyncExternalStore(subscribeLocalePreference, getLocalePreference);
  return [locale, setLocalePreference];
}
