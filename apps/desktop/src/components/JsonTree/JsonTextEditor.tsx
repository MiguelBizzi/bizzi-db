import { useEffect, useMemo, useRef } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { javascript } from '@codemirror/lang-javascript';
import { syntaxHighlighting } from '@codemirror/language';
import { Prec } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { useI18n } from '../../i18n';
import { BASIC_SETUP_WITHOUT_KEYMAPS, EDITOR_KEYMAP } from '../../lib/editorKeymap';
import { TreeParseError } from '../../lib/jsonTree/parseJson';
import type { MessageError } from '../../lib/messageError';
import { documentHighlightStyle } from '../../lib/sqlSyntaxTheme';
import { sqlEditorTheme } from '../SqlEditor/editorTheme';
import { useWithCodeText } from '../SqlEditor/useWithCodeText';

interface JsonTextEditorProps {
  value: string;
  error: MessageError | null;
  readOnly: boolean;
  autoFocus: boolean;
  /** Starts on the second line, inside the braces of an empty template. */
  placeCaretInside?: boolean;
  onChange: (text: string) => void;
  onSaveKey: () => void;
}

function showErrorLine(view: EditorView, error: MessageError | null) {
  if (!(error instanceof TreeParseError) || error.line === undefined) return;
  const line = view.state.doc.line(Math.max(1, Math.min(error.line, view.state.doc.lines)));
  view.dispatch({ selection: { anchor: line.from }, scrollIntoView: true });
  view.focus();
}

export function JsonTextEditor({
  value,
  error,
  readOnly,
  autoFocus,
  placeCaretInside = false,
  onChange,
  onSaveKey,
}: JsonTextEditorProps) {
  const { t } = useI18n();
  const viewRef = useRef<EditorView | null>(null);
  const onSaveKeyRef = useRef(onSaveKey);
  onSaveKeyRef.current = onSaveKey;

  useEffect(() => {
    if (viewRef.current) showErrorLine(viewRef.current, error);
  }, [error]);

  const baseExtensions = useMemo(
    () => [
      javascript(),
      syntaxHighlighting(documentHighlightStyle),
      sqlEditorTheme,
      EditorView.lineWrapping,
      EditorView.contentAttributes.of({ 'aria-label': t('table.json.text') }),
      // The page sees Mod-Enter before the native menu, and the default keymap would insert a line.
      Prec.highest(
        keymap.of([
          {
            key: 'Mod-Enter',
            run: () => {
              onSaveKeyRef.current();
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
    <CodeMirror
      value={value}
      theme="none"
      height="100%"
      autoFocus={autoFocus}
      readOnly={readOnly}
      basicSetup={{
        lineNumbers: true,
        foldGutter: true,
        highlightActiveLine: false,
        autocompletion: false,
        ...BASIC_SETUP_WITHOUT_KEYMAPS,
      }}
      extensions={extensions}
      onCreateEditor={(view) => {
        viewRef.current = view;
        if (placeCaretInside) view.dispatch({ selection: { anchor: view.state.doc.line(2).to } });
        showErrorLine(view, error);
      }}
      onChange={onChange}
      className="h-full text-data"
    />
  );
}
