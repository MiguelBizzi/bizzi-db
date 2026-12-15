import { tEn, type T } from '../../i18n';

const FORBIDDEN_DATABASE_CHARS = /[/\\. "$*<>:|?\0]/;
const MAX_DATABASE_BYTES = 64;

/** Client-side mirror of MongoDB's naming rules; the server still validates. */
export function validateCollectionName(name: string, t: T = tEn): string | null {
  if (name === '') return t('lib.document.collectionName.required');
  if (name.includes('$')) return t('lib.document.collectionName.dollar');
  if (name.includes('\0')) return t('lib.document.collectionName.nullChar');
  if (name.startsWith('system.')) return t('lib.document.collectionName.systemPrefix');
  return null;
}

export function validateDatabaseName(name: string, t: T = tEn): string | null {
  if (name === '') return t('lib.document.databaseName.required');
  if (FORBIDDEN_DATABASE_CHARS.test(name)) {
    return t('lib.document.databaseName.forbiddenChars');
  }
  if (new TextEncoder().encode(name).length > MAX_DATABASE_BYTES) {
    return t('lib.document.databaseName.tooLong');
  }
  return null;
}
