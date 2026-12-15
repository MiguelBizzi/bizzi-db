import type { IndexDraft } from '@db/shared';
import type { DocumentCapabilities } from '@db/database';
import { tEn, type T } from '../../i18n';

/** User-facing sentences; the server still has the last word. */
export function validateIndexDraft(draft: IndexDraft, caps: DocumentCapabilities, t: T = tEn): string[] {
  if (draft.keys.length === 0) return [t('lib.document.indexDraft.addKey')];
  const errors: string[] = [];
  const fields = draft.keys.map(([field]) => field.trim());
  const kinds = draft.keys.map(([, kind]) => kind);

  if (fields.some((field) => field === '')) errors.push(t('lib.document.indexDraft.keyNeedsField'));

  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const field of fields) {
    if (field === '') continue;
    if (seen.has(field)) repeated.add(field);
    seen.add(field);
  }
  for (const field of repeated) errors.push(t('lib.document.indexDraft.repeatedField', { field }));

  if (kinds.includes('hashed')) {
    if (draft.keys.length > 1) errors.push(t('lib.document.indexDraft.hashedOneKey'));
    if (draft.unique) errors.push(t('lib.document.indexDraft.hashedNotUnique'));
  }

  if (draft.ttlSeconds != null) {
    if (draft.keys.length !== 1) errors.push(t('lib.document.indexDraft.ttlOneKey'));
    if (!Number.isInteger(draft.ttlSeconds) || draft.ttlSeconds < 0) {
      errors.push(t('lib.document.indexDraft.ttlSeconds'));
    }
  }

  if (!caps.textIndexes && kinds.includes('text')) errors.push(t('lib.document.indexDraft.textUnsupported'));
  if (!caps.geoIndexes && kinds.includes('2dsphere')) errors.push(t('lib.document.indexDraft.geoUnsupported'));
  if (!caps.hashedIndexes && kinds.includes('hashed')) errors.push(t('lib.document.indexDraft.hashedUnsupported'));
  if (!caps.ttlIndexes && draft.ttlSeconds != null) errors.push(t('lib.document.indexDraft.ttlUnsupported'));
  if (!caps.hiddenIndexes && draft.hidden) errors.push(t('lib.document.indexDraft.hiddenUnsupported'));
  if (!caps.partialIndexes && draft.partialFilter.trim() !== '') {
    errors.push(t('lib.document.indexDraft.partialUnsupported'));
  }
  return errors;
}

export function indexKeysLabel(keys: [string, string][]): string {
  const parts = keys.map(([field, kind]) => `${field}: ${/^-?\d+$/.test(kind) ? kind : JSON.stringify(kind)}`);
  return `{ ${parts.join(', ')} }`;
}

export function indexDraftSummary(draft: IndexDraft): string {
  const flags: string[] = [];
  if (draft.unique) flags.push('unique');
  if (draft.sparse) flags.push('sparse');
  if (draft.hidden) flags.push('hidden');
  if (draft.ttlSeconds != null) flags.push(`ttl ${draft.ttlSeconds}s`);
  if (draft.partialFilter.trim() !== '') flags.push('partial');
  const keys = indexKeysLabel(draft.keys);
  return flags.length > 0 ? `${keys} ${flags.join(', ')}` : keys;
}
