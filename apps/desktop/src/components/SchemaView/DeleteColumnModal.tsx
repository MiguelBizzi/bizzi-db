import React, { useEffect, useState } from 'react';
import { OverlayPresence } from '../ui/OverlayPresence';
import { Modal, ModalPanel } from '../ui/Modal';
import { AlertTriangle, Trash2, X } from 'lucide-react';
import { ErrorNotice } from '../ui/ErrorNotice';
import type { ColumnDefinition, DatabaseDialect, TableSchema } from '../../types';
import { tableDdlFor } from '../../lib/ddl/registry';
import { canConfirmDelete } from '../../lib/schemaChange';
import { useI18n } from '../../i18n';
import { useWorkspaceCovered } from '../../lib/settings/workspaceCovered';

interface DeleteColumnModalProps {
  isOpen: boolean;
  dialect: DatabaseDialect;
  table: TableSchema;
  column: ColumnDefinition | null;
  disabled?: boolean;
  onClose: () => void;
  onExecute: (sql: string) => Promise<{ error?: string }>;
}

const DeleteColumnModalBody: React.FC<DeleteColumnModalProps> = ({
  isOpen,
  dialect,
  table,
  column,
  disabled,
  onClose,
  onExecute,
}) => {
  const { t, rich } = useI18n();
  const [typed, setTyped] = useState('');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setTyped('');
    setSubmitError(null);
    setSubmitting(false);
  }, [isOpen, column?.name]);

  const covered = useWorkspaceCovered();
  useEffect(() => {
    if (!isOpen || covered) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, covered, onClose]);

  if (!isOpen || !column) return null;

  const sql = tableDdlFor(dialect)?.buildDropColumnSql(table, column.name) ?? '';
  const matched = canConfirmDelete(typed, column.name);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting || disabled || !matched) return;
    setSubmitError(null);
    setSubmitting(true);
    try {
      const result = await onExecute(sql);
      if (result.error) {
        setSubmitError(result.error);
        return;
      }
      onClose();
    } catch (error: unknown) {
      setSubmitError(error instanceof Error ? error.message : t('schema.deleteColumn.failed'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal>
      <ModalPanel
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-column-title"
        className="w-full max-w-md bg-popover border border-border rounded-2xl shadow-2xl overflow-hidden flex flex-col text-popover-foreground"
      >
        <header className="px-4 py-3 border-b border-border flex items-center justify-between bg-background/60">
          <div className="flex items-center gap-2 min-w-0">
            <Trash2 className="w-4 h-4 text-rose-500 shrink-0" aria-hidden="true" />
            <span id="delete-column-title" className="font-label text-xs font-bold text-foreground truncate">
              {t('schema.deleteColumn.title')}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-accent text-muted-foreground hover:text-foreground"
            aria-label={t('schema.deleteColumn.close')}
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <form onSubmit={handleSubmit} className="p-4 space-y-3">
          {submitError && (
            <ErrorNotice message={submitError} className="field-message p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-[0.6875rem] font-label" />
          )}

          <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-200 text-[0.6875rem] font-label flex items-start gap-2">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>
              {rich(
                'schema.deleteColumn.warning',
                { b: (chunk) => <span className="font-mono font-bold">{chunk}</span> },
                { name: column.name }
              )}
            </span>
          </div>

          <div>
            <label
              htmlFor="delete-column-confirm"
              className="block text-[0.625rem] font-bold tracking-wide text-muted-foreground mb-1"
            >
              {rich(
                'schema.typeToConfirm',
                { code: (chunk) => <span className="font-mono text-foreground normal-case">{chunk}</span> },
                { name: column.name }
              )}
            </label>
            <input
              id="delete-column-confirm"
              type="text"
              value={typed}
              disabled={disabled || submitting}
              onChange={(event) => setTyped(event.target.value)}
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              className="w-full px-3 py-2 bg-background border border-rose-500 rounded-xl text-xs font-mono text-foreground placeholder-muted-foreground outline-none focus:outline-none focus:border-rose-500 focus:ring-1 focus:ring-inset focus:ring-rose-500"
            />
          </div>

          <div className="rounded-xl bg-background border border-rose-500/20 p-2.5 space-y-1">
            <div className="text-[0.625rem] font-bold uppercase tracking-wider text-rose-300">
              {t('viewDesigner.sqlPreview')}
            </div>
            <pre className="text-data-sm font-mono text-foreground/90 whitespace-pre-wrap break-all">
              {sql}
            </pre>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="pressable px-3 py-1.5 rounded-lg hover:bg-accent text-muted-foreground text-xs transition-colors"
            >
              {t('common.actions.cancel')}
            </button>
            <button
              type="submit"
              disabled={!matched || submitting || disabled}
              className="pressable flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold shadow-md transition-colors disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{submitting ? t('schema.staging') : t('schema.stageDelete')}</span>
            </button>
          </div>
        </form>
      </ModalPanel>
    </Modal>
  );
};

export const DeleteColumnModal: React.FC<DeleteColumnModalProps> = (props) => (
  <OverlayPresence isOpen={Boolean(props.isOpen && props.column)}>
    <DeleteColumnModalBody {...props} />
  </OverlayPresence>
);
