import { useEffect, useId, useLayoutEffect, useMemo, useRef } from 'react';
import { useIsPresent } from 'motion/react';
import { AlertTriangle } from 'lucide-react';
import { engineMeta } from '@db/database';
import type { StatementRisk } from '@db/shared';
import type { ConnectionProfile } from '../../types';
import { useI18n } from '../../i18n';
import { warningSummary } from '../../lib/destructiveWarning';
import { SqlCodeViewer } from '../SqlEditor/SqlCodeViewer';
import { EnvironmentBadge } from '../ui/EnvironmentBadge';
import { Modal, ModalPanel } from '../ui/Modal';
import { OverlayPresence } from '../ui/OverlayPresence';

export interface DestructiveWarning {
  risks: StatementRisk[];
  /** The connection the text will run on, which may not be the one open by now. */
  profile: ConnectionProfile;
}

interface DestructiveWarningModalProps {
  /** `null` while closed. */
  warning: DestructiveWarning | null;
  onRun: () => void;
  onCancel: () => void;
  onOpenSettings: () => void;
  /** Puts the focus back where it was in the workspace. */
  returnFocus: () => void;
}

function DestructiveWarningBody({
  warning: { risks, profile },
  onRun,
  onCancel,
  onOpenSettings,
  returnFocus,
}: DestructiveWarningModalProps & { warning: DestructiveWarning }) {
  const { t, rich } = useI18n();
  const isPresent = useIsPresent();
  const heading = useId();
  const summary = useId();
  const cancel = useRef<HTMLButtonElement>(null);
  const returnFocusRef = useRef(returnFocus);
  returnFocusRef.current = returnFocus;
  const { messages, code, mayHaveMore } = useMemo(
    () => warningSummary(risks, engineMeta(profile.dialect)?.paradigm ?? 'relational', t),
    [risks, profile.dialect, t],
  );

  // The focus goes back as the dialog starts to fade, so typing reaches the editor at once. Not in a
  // cleanup: React runs those before it restores the focus to the button that had it.
  useLayoutEffect(() => {
    if (isPresent) cancel.current?.focus();
    else returnFocusRef.current();
  }, [isPresent]);

  useEffect(() => {
    if (!isPresent) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isPresent, onCancel]);

  return (
    <Modal>
      <ModalPanel
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={heading}
        aria-describedby={summary}
        // The Enter of a held Mod-Enter repeats on the focused button and would close the warning unread.
        onKeyDown={(event) => {
          if (event.key === 'Enter' && event.repeat) event.preventDefault();
        }}
        className="w-full max-w-xl max-h-full bg-popover border border-border rounded-2xl shadow-2xl overflow-hidden flex flex-col font-sans text-popover-foreground"
      >
        <header className="px-4 py-3 border-b border-border flex items-center gap-2 bg-background/60 shrink-0">
          <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" aria-hidden="true" />
          <h2 id={heading} className="font-label text-sm font-bold text-foreground">
            {t('warning.title')}
          </h2>
        </header>

        <div className="p-4 space-y-3 min-h-0 overflow-y-auto">
          <div id={summary} className="space-y-3">
            <p className="flex items-center gap-2 text-xs">
              <span className="min-w-0 break-words font-semibold text-foreground">{profile.name}</span>
              <EnvironmentBadge environment={profile.environment} />
            </p>
            <ul
              tabIndex={0}
              aria-labelledby={heading}
              className="max-h-36 overflow-y-auto p-2.5 space-y-1 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs font-label"
            >
              {messages.map(({ message, count }) => (
                <li key={message} className="break-words">
                  {message}
                  {count > 1 && <span className="font-mono"> ×{count}</span>}
                </li>
              ))}
              {mayHaveMore && <li>{t('warning.mayHaveMore', { count: String(risks.length) })}</li>}
            </ul>
          </div>
          <div
            role="region"
            tabIndex={0}
            aria-label={t('warning.code')}
            className="max-h-60 overflow-y-auto rounded-lg border border-border bg-background"
          >
            <SqlCodeViewer
              value={code}
              dialect={profile.dialect}
              lineNumbers={false}
              aria-label={t('warning.code')}
            />
          </div>
        </div>

        <footer className="px-4 py-3 border-t border-border flex flex-wrap items-center justify-between gap-3 shrink-0">
          <p className="flex-1 min-w-48 text-[0.6875rem] text-muted-foreground">
            {rich('warning.turnOff', {
              link: (chunk) => (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="text-primary underline underline-offset-2 hover:opacity-80"
                >
                  {chunk}
                </button>
              ),
            })}
          </p>
          <div className="flex items-center gap-2">
            <button
              ref={cancel}
              type="button"
              onClick={onCancel}
              className="pressable px-3 py-1.5 rounded-lg hover:bg-accent text-muted-foreground text-xs transition-colors"
            >
              {t('common.actions.cancel')}
            </button>
            <button
              type="button"
              onClick={onRun}
              className="pressable px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold shadow-md transition-colors"
            >
              {t('warning.run')}
            </button>
          </div>
        </footer>
      </ModalPanel>
    </Modal>
  );
}

export function DestructiveWarningModal({ warning, ...rest }: DestructiveWarningModalProps) {
  return (
    <OverlayPresence isOpen={warning !== null}>
      {warning && <DestructiveWarningBody warning={warning} {...rest} />}
    </OverlayPresence>
  );
}
