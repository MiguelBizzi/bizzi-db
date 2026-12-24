import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { PathExpression } from '@db/database';
import { OverlayPresence } from '../ui/OverlayPresence';
import { Modal, ModalPanel } from '../ui/Modal';
import { JsonValueEditor } from '../JsonTree/JsonValueEditor';
import type { TreePath } from '../../lib/document/docTree';
import { invokeErrorMessage } from '../../lib/invokeError';
import { openDraft, showText, type TreeDraft } from '../../lib/jsonTree/draft';
import { draftSaver } from '../../lib/jsonTree/draftSaver';
import type { TreeFormat } from '../../lib/jsonTree/format';
import { useWorkspaceCovered } from '../../lib/settings/workspaceCovered';
import { toast } from '../../lib/toast';
import { X, Check, Copy, Code, AlertCircle } from 'lucide-react';
import { useI18n } from '../../i18n';

interface JsonModalProps {
  isOpen: boolean;
  columnName: string;
  initialValue: unknown;
  onSave: (value: unknown) => void;
  onClose: () => void;
  readOnly?: boolean;
  format: TreeFormat;
  pathExpressions: (path: TreePath, container: boolean) => PathExpression[];
}

const JsonModalBody: React.FC<JsonModalProps> = ({
  columnName,
  initialValue,
  onSave,
  onClose,
  readOnly = false,
  format,
  pathExpressions,
}) => {
  const { t } = useI18n();
  const covered = useWorkspaceCovered();
  const [draft, setDraft] = useState(() => openDraft(format, initialValue));
  const [pendingInvalid, setPendingInvalid] = useState(false);
  const [copied, setCopied] = useState(false);
  // Read while rendering: by the first effect the editor has already taken the focus.
  const [openedFrom] = useState(() => document.activeElement as HTMLElement | null);

  // The editor commits an edit and asks to save in one event, before a render.
  const draftRef = useRef(draft);
  const changeDraft = (next: TreeDraft) => {
    draftRef.current = next;
    setDraft(next);
  };

  // Stays mounted while it fades out, when nothing here may act any more.
  const closed = useRef(false);
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
    };
  }, []);
  const close = () => {
    if (closed.current) return;
    closed.current = true;
    openedFrom?.focus({ preventScroll: true });
    onClose();
  };

  const latest = useRef({ readOnly, pendingInvalid, onSave, close });
  latest.current = { readOnly, pendingInvalid, onSave, close };

  const [saveDraft] = useState(() =>
    draftSaver({
      format,
      original: initialValue,
      current: () =>
        closed.current || latest.current.readOnly || latest.current.pendingInvalid ? null : draftRef.current,
      onInvalid: changeDraft,
      onSave: (value) => latest.current.onSave(value),
      onClose: () => latest.current.close(),
    }),
  );
  const handleSave = () => {
    saveDraft().catch((error) => toast.error(invokeErrorMessage(error, t('table.json.readFailed'), t)));
  };

  useEffect(() => {
    if (covered) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) latest.current.close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [covered]);

  const mayBeRounded = useMemo(
    () => draft.initial !== null && format.mayBeRounded(initialValue, draft.initial),
    [format, initialValue, draft.initial],
  );

  const handleCopy = () => {
    navigator.clipboard.writeText(showText(draft, format).text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Modal>
      <ModalPanel className="w-full max-w-3xl h-[70vh] bg-popover border border-border rounded-2xl shadow-2xl overflow-hidden flex flex-col text-popover-foreground">
        <div className="shrink-0 px-4 py-3 border-b border-border flex items-center justify-between bg-background/60">
          <div className="flex items-center gap-2">
            <Code className="w-4 h-4 text-primary" />
            <span className="font-label text-xs font-bold text-foreground">
              {t(format.title, { column: columnName })}
            </span>
          </div>
          <button
            onClick={close}
            className="p-1 rounded-lg hover:bg-accent text-muted-foreground hover:text-foreground"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {draft.error && (
          <div className="shrink-0 px-4 pt-4">
            <div className="field-message p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2 font-label">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{draft.error.text(t)}</span>
            </div>
          </div>
        )}

        <div className="flex-1 min-h-0">
          <JsonValueEditor
            draft={draft}
            onDraftChange={changeDraft}
            format={format}
            rootLabel={columnName}
            readOnly={readOnly}
            pathExpressions={pathExpressions}
            mayBeRounded={mayBeRounded}
            onPendingInvalid={setPendingInvalid}
            onSaveKey={handleSave}
          />
        </div>

        <div className="shrink-0 px-4 py-3 border-t border-border bg-background/60 flex items-center justify-between">
          <button
            onClick={handleCopy}
            className="pressable flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-muted hover:bg-accent text-foreground text-xs font-label border border-border transition-colors"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? t('ui.copy.copied') : t('table.json.copy')}</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              onClick={close}
              className="pressable px-3 py-1.5 rounded-lg hover:bg-accent text-muted-foreground text-xs transition-colors"
            >
              {readOnly ? t('common.actions.close') : t('common.actions.cancel')}
            </button>
            {!readOnly && (
              <button
                onClick={handleSave}
                disabled={pendingInvalid}
                className="pressable px-4 py-1.5 rounded-lg bg-primary hover:opacity-90 text-primary-foreground text-xs font-semibold shadow-md transition-colors disabled:opacity-50"
              >
                {t('table.json.update')}
              </button>
            )}
          </div>
        </div>
      </ModalPanel>
    </Modal>
  );
};

export const JsonModal: React.FC<JsonModalProps> = (props) => (
  <OverlayPresence isOpen={props.isOpen}>
    <JsonModalBody {...props} />
  </OverlayPresence>
);
