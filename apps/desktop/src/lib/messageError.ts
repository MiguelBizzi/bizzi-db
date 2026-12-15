import type { MessageKey, Params } from '@db/i18n';
import type { DesktopMessages } from '../locales';
import { tEn, type T } from '../i18n';

/**
 * An error whose text is a catalog message, so it reads in the reader's language where it is shown.
 * `message` is the English text, which is what logs and tests see; `text` renders any locale.
 */
export class MessageError extends Error {
  constructor(
    readonly key: MessageKey<DesktopMessages>,
    readonly params: Params = {},
    /** Leads the message as `prefix: text`, for an error about one named field. */
    readonly prefix?: string
  ) {
    super(render(tEn, key, params, prefix));
    this.name = 'MessageError';
  }

  text(t: T): string {
    return render(t, this.key, this.params, this.prefix);
  }
}

function render(t: T, key: MessageKey<DesktopMessages>, params: Params, prefix: string | undefined): string {
  const text = t(key, params);
  return prefix === undefined ? text : `${prefix}: ${text}`;
}
