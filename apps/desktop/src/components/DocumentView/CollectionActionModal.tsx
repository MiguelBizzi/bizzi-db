import React, { useEffect, useState } from 'react';
import { AlertTriangle, Eraser, Trash2, X } from 'lucide-react';
import type { CollectionSchema } from '../../types';
import { collectionActionCopy } from '../../lib/document/collectionAction';
import { canConfirmDelete } from '../../lib/schemaChange';
import { Modal, ModalPanel } from '../ui/Modal';
import { OverlayPresence } from '../ui/OverlayPresence';
import { useI18n } from '../../i18n';

interface CollectionActionModalProps {
  collection: CollectionSchema | null;
  action: 'truncate' | 'drop';
  discardsImport: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

const Body: React.FC<CollectionActionModalProps> = ({ collection, action, discardsImport, onClose, onConfirm }) => {
  const { t, rich } = useI18n();
  const [typed, setTyped] = useState('');

  useEffect(() => setTyped(''), [collection?.id, action]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (!collection) return null;
  const matched = canConfirmDelete(typed, collection.name);
  const copy = collectionActionCopy(action, collection.kind === 'view' ? 'view' : 'collection', t);
  const { title } = copy;
  const Icon = action === 'drop' ? Trash2 : Eraser;

  return (
    <Modal>
      <ModalPanel
        role="dialog"
        aria-modal="true"
        aria-labelledby={copy.titleId}
        className="w-full max-w-md bg-popover border border-border rounded-2xl shadow-2xl overflow-hidden flex flex-col text-popover-foreground"
      >
        <header className="px-4 py-3 border-b border-border flex items-center justify-between bg-background/60">
          <div className="flex items-center gap-2 min-w-0">
            <Icon className="w-4 h-4 text-rose-500 shrink-0" aria-hidden="true" />
            <span id={copy.titleId} className="font-label text-xs font-bold text-foreground truncate">
              {title}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-accent text-muted-foreground hover:text-foreground"
            aria-label={t('document.actionModal.close', { title: title.toLowerCase() })}
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (matched) onConfirm();
          }}
          className="p-4 space-y-3"
        >
          <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-200 text-[0.6875rem] font-label flex items-start gap-2">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>
              {copy.verb} <span className="font-mono font-bold">{collection.id}</span> {copy.effect} {copy.staged}
            </span>
          </div>
          {discardsImport && (
            <p className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300 text-[0.6875rem] font-label">
              {t('lib.pending.emptyDiscardsImport')}
            </p>
          )}
          <div>
            <label
              htmlFor={copy.inputId}
              className="block text-[0.625rem] font-bold tracking-wide text-muted-foreground mb-1"
            >
              {rich(
                'schema.typeToConfirm',
                { code: (chunk) => <span className="font-mono text-foreground normal-case">{chunk}</span> },
                { name: collection.name }
              )}
            </label>
            <input
              id={copy.inputId}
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
              <span>{title}</span>
            </button>
          </div>
        </form>
      </ModalPanel>
    </Modal>
  );
};

export const CollectionActionModal: React.FC<CollectionActionModalProps> = (props) => (
  <OverlayPresence isOpen={props.collection != null}>
    <Body {...props} />
  </OverlayPresence>
);
