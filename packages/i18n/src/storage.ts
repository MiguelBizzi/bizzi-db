import { isLocale, type Locale } from './locales';

export const LOCALE_STORAGE_KEY = 'bizzi.locale';

function defaultStorage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

export function loadStoredLocale(
  storage: Pick<Storage, 'getItem'> | undefined = defaultStorage()
): Locale | null {
  try {
    const raw = storage?.getItem(LOCALE_STORAGE_KEY);
    return isLocale(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function saveStoredLocale(
  locale: Locale,
  storage: Pick<Storage, 'setItem'> | undefined = defaultStorage()
): void {
  try {
    storage?.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Storage can be unavailable; the choice still applies for this session.
  }
}
