import React, { useEffect, useState } from 'react';
import { OverlayPresence } from '../ui/OverlayPresence';
import { Modal, ModalPanel } from '../ui/Modal';
import { AlertTriangle, Eraser, Trash2, X } from 'lucide-react';
import type { DatabaseDialect, TableSchema } from '../../types';
import { canConfirmDelete } from '../../lib/schemaChange';
import { objectDdlFor, tableDdlFor } from '../../lib/ddl/registry';
import { planScript } from '../../lib/ddl/types';
import { useI18n } from '../../i18n';

interface ConfirmTableActionModalProps {
  table: TableSchema | null;
  dialect?: DatabaseDialect;
  action: 'truncate' | 'drop' | null;
  discardsImport: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

const ConfirmTableActionModalBody: React.FC<ConfirmTableActionModalProps> = ({
  table,
  dialect,
  action,
  discardsImport,
  onClose,
  onConfirm,
}) => {
  const { t, rich } = useI18n();
  const [typed, setTyped] = useState('');
  const isOpen = Boolean(table && action);

  useEffect(() => {
    if (!isOpen) return;
    setTyped('');
  }, [isOpen, table?.id, action]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!table || !action) return null;

  const isDrop = action === 'drop';
  const isView = Boolean(table.isView);
  const viewDrop =
    dialect && isView && isDrop ? objectDdlFor(dialect)?.dropView(table, t) : undefined;
  const tables = dialect ? tableDdlFor(dialect) : undefined;
  const sql =
    viewDrop && viewDrop.ok && dialect
      ? planScript(viewDrop, dialect)
      : isDrop
        ? (tables?.buildDropTableSql(table) ?? '')
        : (tables?.buildTruncateTableSql(table) ?? '');
  const matched = canConfirmDelete(typed, table.name);
  const viewNoun = t(table.isMaterialized ? 'viewDesigner.noun.materialized' : 'viewDesigner.noun.view');
  const title = isView
    ? t('schema.confirmTable.deleteView', { noun: viewNoun })
    : isDrop
      ? t('lib.pending.relational.dropTitle')
      : t('lib.pending.relational.emptyTitle');
  const closeLabel = isView
    ? t('schema.confirmTable.closeDeleteView', { noun: viewNoun })
    : isDrop
      ? t('schema.confirmTable.closeDeleteTable')
      : t('schema.confirmTable.closeEmptyTable');
  const strong = { b: (chunk: string) => <span className="font-mono font-bold">{chunk}</span> };
  const qualifiedName = `${table.schema}.${table.name}`;
  const titleId = isDrop ? 'delete-table-title' : 'empty-table-title';
  const Icon = isDrop ? Trash2 : Eraser;

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!matched) return;
    onConfirm();
  };

  return (
    <Modal>
      <ModalPanel
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-full max-w-md bg-popover border border-border rounded-2xl shadow-2xl overflow-hidden flex flex-col text-popover-foreground"
      >
        <header className="px-4 py-3 border-b border-border flex items-center justify-between bg-background/60">
          <div className="flex items-center gap-2 min-w-0">
            <Icon className="w-4 h-4 text-rose-500 shrink-0" aria-hidden="true" />
            <span
              id={titleId}
              className="font-label text-xs font-bold text-foreground truncate"
            >
              {title}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-accent text-muted-foreground hover:text-foreground"
            aria-label={closeLabel}
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <form onSubmit={handleSubmit} className="p-4 space-y-3">
          <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-200 text-[0.6875rem] font-label flex items-start gap-2">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>
              {isView ? (
                rich('schema.confirmTable.dropView', strong, { noun: viewNoun, name: qualifiedName })
              ) : isDrop ? (
                rich('schema.confirmTable.dropTable', strong, { name: qualifiedName })
              ) : (
                rich('schema.confirmTable.emptyTable', strong, { name: qualifiedName })
              )}
            </span>
          </div>

          {discardsImport && (
            <p className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300 text-[0.6875rem] font-label">
              {t('lib.pending.emptyDiscardsImport')}
            </p>
          )}

          <div>
            <label
              htmlFor="confirm-table-action"
              className="block text-[0.625rem] font-bold tracking-wide text-muted-foreground mb-1"
            >
              {rich(
                'schema.typeToConfirm',
                { code: (chunk) => <span className="font-mono text-foreground normal-case">{chunk}</span> },
                { name: table.name }
              )}
            </label>
            <input
              id="confirm-table-action"
              type="text"
              value={typed}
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
              disabled={!matched}
              className="pressable flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold shadow-md transition-colors disabled:opacity-50"
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{isDrop ? t('schema.stageDelete') : t('schema.confirmTable.stageEmpty')}</span>
            </button>
          </div>
        </form>
      </ModalPanel>
    </Modal>
  );
};

export const ConfirmTableActionModal: React.FC<ConfirmTableActionModalProps> = (props) => (
  <OverlayPresence isOpen={Boolean(props.table && props.action)}>
    <ConfirmTableActionModalBody {...props} />
  </OverlayPresence>
);
