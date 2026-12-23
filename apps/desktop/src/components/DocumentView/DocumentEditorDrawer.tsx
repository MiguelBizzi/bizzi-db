import { useEffect, useMemo, useRef, useState } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { javascript } from '@codemirror/lang-javascript';
import { Prec } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { syntaxHighlighting } from '@codemirror/language';
import { Check, FileJson, Loader2, X } from 'lucide-react';
import { sqlHighlightStyle } from '../../lib/sqlSyntaxTheme';
import { EMPTY_INSERT_TEMPLATE } from '../../lib/document/documentInsert';
import { BASIC_SETUP_WITHOUT_KEYMAPS, EDITOR_KEYMAP } from '../../lib/editorKeymap';
import { formatAccelerator } from '../../lib/commands/accelerator';
import { currentPlatform } from '../../lib/commands/shortcutLabel';
import { sqlEditorTheme } from '../SqlEditor/editorTheme';
import { useWithCodeText } from '../SqlEditor/useWithCodeText';
import { useI18n } from '../../i18n';
import { Drawer, DrawerPanel } from '../ui/Drawer';
import { ErrorNotice } from '../ui/ErrorNotice';
import { OverlayPresence } from '../ui/OverlayPresence';
import { useWorkspaceCovered } from '../../lib/settings/workspaceCovered';

export interface DocumentEditorRequest {
  text: string;
  /** `insert` writes a new document; omitted edits the loaded one. */
  mode?: 'edit' | 'insert';
}

interface DocumentEditorDrawerProps {
  request: DocumentEditorRequest | null;
  namespace: string;
  /** Resolves to the error to show, or `null` once the document is staged or inserted. */
  onSave: (text: string) => Promise<string | null>;
  onClose: () => void;
}

const SAVE_KEY = 'CmdOrCtrl+Enter';

const placeCaretInside = (view: EditorView) => {
  view.dispatch({ selection: { anchor: view.state.doc.line(2).to } });
};

function Body({ request, namespace, onSave, onClose }: DocumentEditorDrawerProps & { request: DocumentEditorRequest }) {
  const { t } = useI18n();
  const isInsert = request.mode === 'insert';
  const [text, setText] = useState(request.text);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const textRef = useRef(text);
  textRef.current = text;

  useEffect(() => {
    setText(request.text);
    setError(null);
  }, [request.text]);

  const covered = useWorkspaceCovered();
  useEffect(() => {
    if (covered) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [covered, onClose, busy]);

  const save = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      setError(await onSave(textRef.current));
    } finally {
      setBusy(false);
    }
  };
  const saveRef = useRef(save);
  saveRef.current = save;

  const baseExtensions = useMemo(
    () => [
      javascript(),
      syntaxHighlighting(sqlHighlightStyle),
      sqlEditorTheme,
      EditorView.lineWrapping,
      EditorView.contentAttributes.of({ 'aria-label': t('common.terms.document') }),
      // The page sees Mod-Enter before the native menu, and the default keymap would insert a line.
      Prec.highest(
        keymap.of([
          {
            key: 'Mod-Enter',
            run: () => {
              void saveRef.current();
              return true;
            },
          },
        ]),
      ),
      keymap.of(EDITOR_KEYMAP),
    ],
    [t],
  );
  const extensions = useWithCodeText(baseExtensions);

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
          <CodeMirror
            value={text}
            theme="none"
            height="100%"
            autoFocus
            basicSetup={{
              lineNumbers: true,
              foldGutter: true,
              highlightActiveLine: false,
              autocompletion: false,
              ...BASIC_SETUP_WITHOUT_KEYMAPS,
            }}
            extensions={extensions}
            onCreateEditor={request.text === EMPTY_INSERT_TEMPLATE ? placeCaretInside : undefined}
            onChange={setText}
            className="h-full text-data"
          />
        </div>

        <footer className="px-4 py-3 border-t border-border bg-background/60 flex items-center justify-between gap-2 shrink-0">
          <span className="text-[0.625rem] text-muted-foreground font-label">
            {t('document.editor.hint')}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-2.5 py-1.5 rounded-lg bg-background hover:bg-accent text-foreground border border-border text-xs font-medium transition-colors"
            >
              {t('common.actions.cancel')}
            </button>
            <button
              type="button"
              onClick={() => void save()}
              disabled={busy}
              title={formatAccelerator(SAVE_KEY, currentPlatform())}
              className="pressable flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold shadow-md transition-colors disabled:opacity-50 bg-emerald-600 hover:bg-emerald-500 text-white"
            >
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
              <span>{t(isInsert ? 'document.editor.insert' : 'document.editor.stage')}</span>
            </button>
          </div>
        </footer>
      </DrawerPanel>
    </Drawer>
  );
}

/** Edits or inserts a whole document as text; a refused save stays inline and the drawer stays open. */
export function DocumentEditorDrawer(props: DocumentEditorDrawerProps) {
  return (
    <OverlayPresence isOpen={props.request !== null}>
      {props.request && <Body {...props} request={props.request} />}
    </OverlayPresence>
  );
}
