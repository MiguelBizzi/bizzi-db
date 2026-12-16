import { tEn, type T } from '../i18n';
import { MessageError } from './messageError';
import { localizeInvokeError } from './rustMessages';

export function invokeErrorMessage(err: unknown, fallback?: string, t: T = tEn): string {
  if (err instanceof MessageError) return err.text(t);
  const fallbackText = fallback ?? t('errors.invoke.fallback');
  if (typeof err === 'string') {
    const trimmed = err.trim();
    return trimmed ? localizeInvokeError(trimmed, t) : fallbackText;
  }
  if (err instanceof Error) {
    const trimmed = err.message.trim();
    return trimmed ? localizeInvokeError(trimmed, t) : fallbackText;
  }
  if (err && typeof err === 'object' && 'message' in err) {
    const message = (err as { message: unknown }).message;
    if (typeof message === 'string' && message.trim()) return localizeInvokeError(message.trim(), t);
  }
  return fallbackText;
}
