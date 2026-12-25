import { tEn, type T } from '../i18n';
import type { SessionHold } from './connectionSessions';
import { applyErrorNotice, interruptedApply, type ApplyCounts } from './pendingByConnection';
import { localizeApplyError } from './platformChanges';

export interface ApplyMessages {
  drawer(message: string): void;
  error(message: string): void;
  info(message: string): void;
}

/**
 * What one apply tells the user. While its connection stays open only errors go through here; the
 * drawer shows what was applied.
 */
export function createApplyReport(
  hold: SessionHold,
  name: string,
  openConnectionId: () => string | null,
  show: ApplyMessages,
  t: T = tEn,
) {
  let told = false;

  /** `note` says what the failed apply left behind. */
  const failed = (message: string, note?: string) => {
    const error = localizeApplyError(message, t);
    const notice = applyErrorNotice(hold, name, openConnectionId(), note ? `${note} ${error}` : error);
    show[notice.surface === 'drawer' ? 'drawer' : 'error'](notice.message);
  };

  /** Call it wherever the apply may end: it speaks once, and only if the connection changed. */
  const interrupted = (counts: ApplyCounts) => {
    const message = told ? null : interruptedApply(hold, name, openConnectionId(), counts, t);
    if (message === null) return;
    told = true;
    show[counts.unsent > 0 ? 'error' : 'info'](message);
  };

  return {
    failed,
    interrupted,

    /** For an error thrown at any point; after the changes ran, it can only be about refreshing. */
    rejected(message: string, counts: ApplyCounts) {
      const isOpen = openConnectionId() === hold.connectionId && hold.isCurrent();
      if (counts.applied > 0 && !isOpen) interrupted(counts);
      else failed(message);
    },

    /**
     * Turns a rejected call into its error once the connection has changed, so that the apply goes on
     * to say what it did not send. Whether the call itself ran is not known.
     */
    async attempt(
      call: () => Promise<string | null>,
      describe: (error: unknown) => string,
    ): Promise<string | null> {
      try {
        return await call();
      } catch (error) {
        if (hold.canSend()) throw error;
        return describe(error);
      }
    },
  };
}

export type ApplyReport = ReturnType<typeof createApplyReport>;
