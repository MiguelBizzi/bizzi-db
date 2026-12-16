import { tEn, type T } from '../i18n';
import { invokeErrorMessage } from './invokeError';

export async function refreshConnectionSchemas(
  loadSchema: (connectionId: string) => Promise<unknown>,
  connectionId: string,
  t: T = tEn
): Promise<string | null> {
  try {
    await loadSchema(connectionId);
    return null;
  } catch (e: unknown) {
    return invokeErrorMessage(e, undefined, t);
  }
}
