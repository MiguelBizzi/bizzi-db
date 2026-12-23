import { systemFontsList } from '@db/core';
import type { SystemFont } from '@db/shared';

/** One scan serves the whole session, since reading every font file is slow. A failed one is not kept. */
export function createInstalledFonts(scan: () => Promise<SystemFont[]>): () => Promise<SystemFont[]> {
  let fonts: Promise<SystemFont[]> | null = null;
  return () =>
    (fonts ??= scan().catch((error: unknown) => {
      fonts = null;
      throw error;
    }));
}

export const loadInstalledFonts = createInstalledFonts(systemFontsList);
