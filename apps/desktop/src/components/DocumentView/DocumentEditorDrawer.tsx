import { useEffect, useRef, useState } from 'react';
import type { PathExpression } from '@db/database';
import { Check, FileJson, Loader2, X } from 'lucide-react';
import { bsonFormat } from '../../lib/document/bsonFormat';
import { EMPTY_INSERT_TEMPLATE } from '../../lib/document/documentInsert';
import {
  documentDraftText,
  isDocumentPathLocked,
  openDocumentDraft,
  type DocumentEditorRequest,
} from '../../lib/document/documentEditor';
import { documentId, previewText, type TreePath } from '../../lib/document/docTree';
import type { TreeDraft } from '../../lib/jsonTree/draft';
import { formatAccelerator } from '../../lib/commands/accelerator';
import { currentPlatform } from '../../lib/commands/shortcutLabel';
import { useI18n } from '../../i18n';
import { JsonValueEditor } from '../JsonTree/JsonValueEditor';
import { Drawer, DrawerPanel } from '../ui/Drawer';
import { ErrorNotice } from '../ui/ErrorNotice';
import { OverlayPresence } from '../ui/OverlayPresence';
import { useWorkspaceCovered } from '../../lib/settings/workspaceCovered';

interface DocumentEditorDrawerProps {
  request: DocumentEditorRequest | null;
  namespace: string;
  pathExpressions: (path: TreePath, container: boolean) => PathExpression[];
  /** Resolves to the error to show, or `null` once the document is staged or inserted. */
  onSave: (text: string) => Promise<string | null>;
  onClose: () => void;
}

const SAVE_KEY = 'CmdOrCtrl+Enter';

function Body({
  request,
  namespace,
  pathExpressions,
  onSave,
  onClose,
}: DocumentEditorDrawerProps & { request: DocumentEditorRequest }) {
  const { t } = useI18n();
  const isInsert = request.mode === 'insert';
  const readOnly = !isInsert && request.readOnly;
  const [draft, setDraft] = useState(() => openDocumentDraft(request));
  const [saveError, setSaveError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingInvalid, setPendingInvalid] = useState(false);
  const error = draft.error?.text(t) ?? saveError;

  // The editor commits an edit and asks to save in one event, before a render.
  const draftRef = useRef(draft);
  const changeDraft = (next: TreeDraft) => {
    // Another mode, or a newer error, answers what the last save said.
    if (next.mode !== draftRef.current.mode || next.error) setSaveError(null);
    draftRef.current = next;
    setDraft(next);
  };

  const covered = useWorkspaceCovered();
  useEffect(() => {
    if (covered) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [covered, onClose, busy]);

  const saving = useRef(false);
  const save = async () => {
    if (saving.current || pendingInvalid) return;
    saving.current = true;
    setBusy(true);
    setSaveError(null);
    if (draftRef.current.error) changeDraft({ ...draftRef.current, error: null });
    try {
      setSaveError(await onSave(documentDraftText(draftRef.current)));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  const id = isInsert ? undefined : documentId(request.document);

  return (
    <Drawer onScrimClick={busy ? undefined : onClose}>
      <DrawerPanel
        role="dialog"
        aria-modal="true"
        aria-labelledby="document-editor-title"
        className="fixed inset-y-0 right-0 z-50 w-full max-w-2xl bg-popover border-l border-border shadow-2xl flex flex-col font-sans text-popover-foreground outline-none"
      >
        <header className="px-4 py-3 border-b border-border bg-background/60 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <FileJson className="w-4 h-4 text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <div id="document-editor-title" className="font-label text-xs font-bold text-foreground">
                {t(isInsert ? 'document.editor.insertTitle' : 'document.editor.editTitle')}
              </div>
              <div className="text-[0.625rem] text-muted-foreground font-mono truncate">{namespace}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-accent text-muted-foreground hover:text-foreground"
            aria-label={t('document.editor.close')}
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        {error && (
          <div className="border-b bg-rose-500/10 border-rose-500/20 px-4 py-2 flex items-start gap-3">
            <ErrorNotice message={error} className="flex-1 text-[0.6875rem] font-label text-rose-300" />
          </div>
        )}

        <div className="flex-1 min-h-0">
          <JsonValueEditor
            draft={draft}
            onDraftChange={changeDraft}
            format={bsonFormat}
            rootLabel={id ? previewText(id, 60, t) : t('common.terms.document')}
            textLabel={t('common.terms.document')}
            // What is typed while a save runs would be in neither the save nor the closed drawer.
            readOnly={readOnly || busy}
            isLocked={(path) => isDocumentPathLocked(request.mode, path)}
            pathExpressions={pathExpressions}
            placeCaretInside={isInsert && request.text === EMPTY_INSERT_TEMPLATE}
            onPendingInvalid={setPendingInvalid}
            onSaveKey={() => void save()}
          />
        </div>

        <footer className="px-4 py-3 border-t border-border bg-background/60 flex items-center justify-between gap-2 shrink-0">
          <span className="text-[0.625rem] text-muted-foreground font-label">
            {!readOnly && t('document.editor.hint')}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-2.5 py-1.5 rounded-lg bg-background hover:bg-accent text-foreground border border-border text-xs font-medium transition-colors"
            >
              {t(readOnly ? 'common.actions.close' : 'common.actions.cancel')}
            </button>
            {!readOnly && (
              <button
                type="button"
                onClick={() => void save()}
                disabled={busy || pendingInvalid}
                title={formatAccelerator(SAVE_KEY, currentPlatform())}
                className="pressable flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold shadow-md transition-colors disabled:opacity-50 bg-emerald-600 hover:bg-emerald-500 text-white"
              >
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                <span>{t(isInsert ? 'document.editor.insert' : 'document.editor.stage')}</span>
              </button>
            )}
          </div>
        </footer>
      </DrawerPanel>
    </Drawer>
  );
}

/** Edits or inserts a whole document; a refused save stays inline and the drawer stays open. */
export function DocumentEditorDrawer(props: DocumentEditorDrawerProps) {
  return (
    <OverlayPresence isOpen={props.request !== null}>
      {props.request && <Body {...props} request={props.request} />}
    </OverlayPresence>
  );
}
