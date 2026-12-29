import { useEffect, useId, useRef, useState } from 'react';
import { useIsPresent } from 'motion/react';
import { AlertTriangle, KeyRound } from 'lucide-react';
import type { SshHostKeyInfo, SshHostKeyQuestion } from '@db/shared';
import { useI18n } from '../../i18n';
import { keepTabInside } from '../../lib/focusTrap';
import { serverLabel } from '../../lib/sshHostKey';
import { Checkbox } from '../ui/Checkbox';
import { CopyButton } from '../ui/CopyButton';
import { Modal, ModalPanel } from '../ui/Modal';
import { OverlayPresence } from '../ui/OverlayPresence';

interface SshHostKeyModalProps {
  /** `null` while closed. */
  question: SshHostKeyQuestion | null;
  onTrust: () => void;
  onCancel: () => void;
}

function Fingerprint({ label, info }: { label: string; info: SshHostKeyInfo }) {
  return (
    <div className="space-y-1">
      <p className="font-label text-[0.6875rem] text-muted-foreground">{label}</p>
      <div className="flex items-center gap-2 px-2.5 py-2 rounded-lg border border-border bg-background">
        <code className="flex-1 min-w-0 break-all select-text font-mono text-xs text-foreground">
          {info.fingerprint}
        </code>
        <CopyButton text={info.fingerprint} />
      </div>
    </div>
  );
}

function SshHostKeyBody({
  question,
  onTrust,
  onCancel,
}: SshHostKeyModalProps & { question: SshHostKeyQuestion }) {
  const { t } = useI18n();
  const isPresent = useIsPresent();
  const heading = useId();
  const intro = useId();
  const checkbox = useId();
  const panel = useRef<HTMLDivElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const [isChecked, setIsChecked] = useState(false);
  const { offered, trusted } = question;
  const server = serverLabel(question);
  const Icon = trusted ? AlertTriangle : KeyRound;

  useEffect(() => cancel.current?.focus(), []);

  useEffect(() => {
    if (!isPresent) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel();
      keepTabInside(event, panel.current);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isPresent, onCancel]);

  return (
    <Modal>
      <ModalPanel
        ref={panel}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={heading}
        aria-describedby={intro}
        className="w-full max-w-lg max-h-full bg-popover border border-border rounded-2xl shadow-2xl overflow-hidden flex flex-col font-sans text-popover-foreground"
      >
        <header className="px-4 py-3 border-b border-border flex items-center gap-2 bg-background/60 shrink-0">
          <Icon
            className={`w-4 h-4 shrink-0 ${trusted ? 'text-rose-500' : 'text-primary'}`}
            aria-hidden="true"
          />
          <h2 id={heading} className="font-label text-sm font-bold text-foreground">
            {t(trusted ? 'connection.hostKey.changedTitle' : 'connection.hostKey.title')}
          </h2>
        </header>

        <div className="p-4 space-y-3 min-h-0 overflow-y-auto">
          <p id={intro} className="text-xs leading-relaxed text-foreground break-words">
            {t(trusted ? 'connection.hostKey.changedIntro' : 'connection.hostKey.intro', { server })}
          </p>
          {trusted && (
            <Fingerprint
              label={t('connection.hostKey.trustedKey', { algorithm: trusted.algorithm })}
              info={trusted}
            />
          )}
          <Fingerprint
            label={t(trusted ? 'connection.hostKey.newKey' : 'connection.hostKey.fingerprint', {
              algorithm: offered.algorithm,
            })}
            info={offered}
          />
          {trusted && (
            <label htmlFor={checkbox} className="flex items-center gap-2 text-xs text-foreground">
              <Checkbox id={checkbox} checked={isChecked} onCheckedChange={setIsChecked} />
              {t('connection.hostKey.checked')}
            </label>
          )}
        </div>

        <footer className="px-4 py-3 border-t border-border flex flex-wrap items-center justify-end gap-2 shrink-0">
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
            onClick={onTrust}
            disabled={Boolean(trusted) && !isChecked}
            className={`pressable px-4 py-1.5 rounded-lg text-xs font-semibold shadow-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
              trusted
                ? 'bg-rose-600 hover:bg-rose-500 text-white'
                : 'bg-primary hover:bg-primary/90 text-primary-foreground'
            }`}
          >
            {t(trusted ? 'connection.hostKey.replace' : 'connection.hostKey.trust')}
          </button>
        </footer>
      </ModalPanel>
    </Modal>
  );
}

export function SshHostKeyModal({ question, ...rest }: SshHostKeyModalProps) {
  return (
    <OverlayPresence isOpen={question !== null}>
      {question && <SshHostKeyBody question={question} {...rest} />}
    </OverlayPresence>
  );
}
