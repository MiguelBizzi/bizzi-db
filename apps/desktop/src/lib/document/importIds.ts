const COUNTER_LIMIT = 0x1000000;

const hex = (value: number, digits: number) => value.toString(16).padStart(digits, '0');

/** An ObjectId without its counter: seconds since 1970, then five random bytes. */
export function objectIdPrefix(now = new Date()): string {
  const random = crypto.getRandomValues(new Uint8Array(5));
  return hex(Math.floor(now.getTime() / 1000), 8) + [...random].map((byte) => hex(byte, 2)).join('');
}

/**
 * The ObjectId for the first of the last `left` documents of an import. Counting from the end keeps
 * every document's id when the ones before it are stored and leave staging, so a retry of a document
 * that was stored after all fails as a duplicate instead of adding it again.
 */
export function firstImportId(prefix: string, left: number): string {
  return prefix + hex(COUNTER_LIMIT - left, 6);
}
