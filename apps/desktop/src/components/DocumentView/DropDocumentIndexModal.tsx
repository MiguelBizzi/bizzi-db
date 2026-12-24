import { useEffect, useState, type FormEvent } from 'react';
import { AlertTriangle, Trash2, X } from 'lucide-react';
import type { CollectionSchema, DocumentIndex } from '@db/shared';
import { stagedIndexDrop } from '../../lib/document/collectionStructure';
import { canConfirmDelete } from '../../lib/schemaChange';
import type { StagedSchemaChange } from '../../lib/schemaQueue';
import { Modal, ModalPanel } from '../ui/Modal';
import { useI18n } from '../../i18n';
import { OverlayPresence } from '../ui/OverlayPresence';
import { useWorkspaceCovered } from '../../lib/settings/workspaceCovered';

interface DropDocumentIndexModalProps {
  /** `null` while closed. */
  index: DocumentIndex | null;
  collection: CollectionSchema;
  disabled?: boolean;
  onClose: () => void;
  onStage: (change: StagedSchemaChange) => void;
}

function Body({
  index,
  collection,
  disabled,
  onClose,
  onStage,
}: DropDocumentIndexModalProps & { index: DocumentIndex }) {
  const { t, rich } = useI18n();
  const [typed, setTyped] = useState('');

  const covered = useWorkspaceCovered();
  useEffect(() => {
    if (covered) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [covered, onClose]);

  const change = stagedIndexDrop(collection, index.name, t);
  const matched = canConfirmDelete(typed, index.name);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (disabled || !matched) return;
    onStage(change);
    onClose();
  };

  return (
    <Modal>
      <ModalPanel
        role="dialog"
        aria-modal="true"
        aria-labelledby="drop-document-index-title"
        className="w-full max-w-md bg-popover border border-border rounded-2xl shadow-2xl overflow-hidden flex flex-col text-popover-foreground"
      >
        <header className="px-4 py-3 border-b border-border flex items-center justify-between bg-background/60">
          <div className="flex items-center gap-2 min-w-0">
            <Trash2 className="w-4 h-4 text-rose-500 shrink-0" aria-hidden="true" />
            <span id="drop-document-index-title" className="font-label text-xs font-bold text-foreground truncate">
              {t('schema.dropIndex.title')}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-accent text-muted-foreground hover:text-foreground"
            aria-label={t('schema.dropIndex.close')}
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <form onSubmit={handleSubmit} className="p-4 space-y-3">
          <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-200 text-[0.6875rem] font-label flex items-start gap-2">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>
              {rich('schema.dropIndex.warning', { b: (chunk) => <span className="font-mono font-bold">{chunk}</span> }, { name: index.name })}
            </span>
          </div>

          <div>
            <label
              htmlFor="drop-document-index-confirm"
              className="block text-[0.625rem] font-bold tracking-wide text-muted-foreground mb-1"
            >
              {rich(
                'schema.typeToConfirm',
                { code: (chunk) => <span className="font-mono text-foreground normal-case">{chunk}</span> },
                { name: index.name }
              )}
            </label>
            <input
              id="drop-document-index-confirm"
              type="text"
              value={typed}
              disabled={disabled}
              onChange={(event) => setTyped(event.target.value)}
              autoFocus
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              className="w-full px-3 py-2 bg-background border border-rose-500 rounded-xl text-xs font-mono text-foreground placeholder-muted-foreground outline-none focus:outline-none focus:border-rose-500 focus:ring-1 focus:ring-inset focus:ring-rose-500"
            />
          </div>

          <div className="rounded-xl bg-background border border-rose-500/20 p-2.5 space-y-1">
            <div className="text-[0.625rem] font-bold uppercase tracking-wider text-rose-300">{t('document.commandPreview')}</div>
            <pre className="text-data-sm font-mono text-foreground/90 whitespace-pre-wrap break-all">{change.sql}</pre>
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
              disabled={!matched || disabled}
              className="pressable flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold shadow-md transition-colors disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{t('schema.stageDelete')}</span>
            </button>
          </div>
        </form>
      </ModalPanel>
    </Modal>
  );
}

export function DropDocumentIndexModal(props: DropDocumentIndexModalProps) {
  return (
    <OverlayPresence isOpen={props.index !== null}>
      {props.index && <Body {...props} index={props.index} />}
    </OverlayPresence>
  );
}
