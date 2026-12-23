import { useEffect, useId, useRef, type FormEvent, type ReactNode } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { useI18n } from '../../i18n';
import type { AccessStep } from '../../lib/accessChanges';
import { useMenuModalGate } from '../../lib/commands/useMenuModalGate';
import type { StagedSchemaChange } from '../../lib/schemaQueue';
import { ErrorNotice } from '../ui/ErrorNotice';
import { Modal, ModalPanel } from '../ui/Modal';
import { useWorkspaceCovered } from '../../lib/settings/workspaceCovered';

export const FIELD =
  'w-full px-3 py-2 bg-background border border-border rounded-xl text-xs font-mono text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary disabled:opacity-50';
export const FIELD_LABEL = 'block text-[0.625rem] font-bold tracking-wide text-muted-foreground mb-1';

/** Mounted inside an OverlayPresence, once per opening. */
export function ChangeDialog({
  title,
  sql,
  warnings = [],
  submitLabel,
  danger = false,
  disabled = false,
  error,
  onSubmit,
  onClose,
  children,
}: {
  title: string;
  /** What will run. Absent while the form does not say. */
  sql?: string;
  warnings?: string[];
  submitLabel: string;
  danger?: boolean;
  disabled?: boolean;
  error?: string;
  onSubmit: () => void;
  onClose: () => void;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const heading = useId();
  useMenuModalGate('platform', true);

  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    // A field with autoFocus has the focus already. Without fields the first control is Cancel.
    if (form.current?.contains(document.activeElement)) return;
    form.current?.querySelector<HTMLElement>('input:enabled, button:enabled')?.focus();
  }, []);

  const covered = useWorkspaceCovered();
  useEffect(() => {
    if (covered) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [covered, onClose]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!disabled) onSubmit();
  };

  return (
    <Modal>
      <ModalPanel
        role="dialog"
        aria-modal="true"
        aria-labelledby={heading}
        className="w-full max-w-md max-h-full bg-popover border border-border rounded-2xl shadow-2xl overflow-hidden flex flex-col text-popover-foreground"
      >
        <header className="px-4 py-3 border-b border-border flex items-center justify-between gap-2 bg-background/60">
          <h2 id={heading} className="font-label text-xs font-bold text-foreground break-words min-w-0">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-accent text-muted-foreground hover:text-foreground"
            aria-label={t('platform.dialog.close')}
          >
            <X className="w-4 h-4" />
          </button>
        </header>
        <form ref={form} onSubmit={submit} className="p-4 space-y-3 overflow-y-auto text-xs">
          {children}
          {warnings.map((warning) => (
            <p
              key={warning}
              className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-[0.6875rem] font-label flex items-start gap-2"
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span className="min-w-0 break-words">{warning}</span>
            </p>
          ))}
          {sql && (
            <div className="rounded-xl bg-background border border-border p-2.5 space-y-1">
              <div className="text-[0.625rem] font-bold uppercase tracking-wider text-muted-foreground">
                {t('viewDesigner.sqlPreview')}
              </div>
              <pre className="max-h-48 overflow-y-auto text-data-sm font-mono text-foreground/90 whitespace-pre-wrap break-all select-text">
                {sql}
              </pre>
            </div>
          )}
          {error && (
            <div role="alert">
              <ErrorNotice
                className="p-2.5 rounded-lg border border-destructive/30 bg-destructive/10 text-destructive"
                message={error}
              />
            </div>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="pressable px-3 py-1.5 rounded-lg hover:bg-accent text-muted-foreground text-xs transition-colors"
            >
              {t('common.actions.cancel')}
            </button>
            <button
              type="submit"
              disabled={disabled}
              className={`pressable px-4 py-1.5 rounded-lg text-xs font-semibold shadow-md transition-colors disabled:opacity-50 ${
                danger
                  ? 'bg-rose-600 hover:bg-rose-500 text-white'
                  : 'bg-primary hover:bg-primary/90 text-primary-foreground'
              }`}
            >
              {submitLabel}
            </button>
          </div>
        </form>
      </ModalPanel>
    </Modal>
  );
}

export function ConfirmDialog({
  change,
  disabled,
  onSubmit,
  onClose,
}: {
  change: StagedSchemaChange;
  disabled: boolean;
  onSubmit: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  return (
    <ChangeDialog
      title={change.title}
      sql={change.sql}
      warnings={change.warnings}
      submitLabel={t('platform.dialog.stage')}
      danger={change.action === 'drop'}
      disabled={disabled}
      onSubmit={onSubmit}
      onClose={onClose}
    />
  );
}

/** The dialog's preview of a step: nothing when it changes nothing. */
export function previewOf(step: AccessStep | undefined): { sql?: string; warnings: string[] } {
  return step?.kind === 'stage' ? { sql: step.change.sql, warnings: step.change.warnings } : { warnings: [] };
}
