import type { DocValue } from '@db/shared';
import { CellParseError } from '../cellCodec';
import { MessageError } from '../messageError';

/**
 * A field the document does not have. Distinct from BSON null: `{ a: null }`
 * and `{}` are different documents, and saving one as the other would add or
 * drop a key.
 */
export const MISSING_FIELD = Object.freeze({ cell: 'missingField' as const });
/** Staged by "Remove field": the key is dropped from the document on apply. */
export const REMOVE_FIELD = Object.freeze({ cell: 'removeField' as const });

type Absent = typeof MISSING_FIELD | typeof REMOVE_FIELD;
export type DocumentCell = DocValue | Absent;

export const isAbsent = (v: DocumentCell): v is Absent => v === MISSING_FIELD || v === REMOVE_FIELD;

/**
 * A grid cell as BSON. The grid's own "Set as" entries stage `null` (NULL) and
 * `''` (Empty), so those raw values are read as BSON null and an empty string.
 */
export function cellDocValue(value: unknown): DocumentCell {
  if (value === MISSING_FIELD || value === REMOVE_FIELD) return value as Absent;
  if (value === null || value === undefined) return { t: 'null' };
  if (typeof value === 'string') return { t: 'string', v: value };
  if (typeof value === 'object' && typeof (value as { t?: unknown }).t === 'string') return value as DocValue;
  if (typeof value === 'object') throw new CellParseError(new MessageError('document.cell.unreadable'));
  return { t: 'string', v: String(value) };
}
