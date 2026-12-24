import { useMemo } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { dialectModule, documentEngine } from '@db/database';
import { javascript } from '@codemirror/lang-javascript';
import { sql, MSSQL, MySQL, PostgreSQL } from '@codemirror/lang-sql';
import { EditorState } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { syntaxHighlighting } from '@codemirror/language';
import { documentHighlightStyle, sqlHighlightStyle } from '../../lib/sqlSyntaxTheme';
import { BASIC_SETUP_WITHOUT_KEYMAPS, EDITOR_KEYMAP } from '../../lib/editorKeymap';
import { editorPhrases } from '../../lib/editorPhrases';
import { useI18n } from '../../i18n';
import type { DatabaseDialect } from '../../types';
import { shellMarks } from '../DocumentView/shellMarks';
import { sqlEditorTheme } from './editorTheme';
import { useWithCodeText } from './useWithCodeText';

const CODEMIRROR_DIALECT = { PostgreSQL, MySQL, MSSQL } as const;

interface SqlCodeViewerProps {
  value: string;
  dialect: DatabaseDialect;
  /** Makes the code editable: plain editing, no autocomplete, lint or run keys. */
  onChange?: (value: string) => void;
  lineNumbers?: boolean;
  className?: string;
  'aria-label'?: string;
}

export function SqlCodeViewer({
  value,
  dialect,
  onChange,
  lineNumbers = true,
  className,
  'aria-label': ariaLabel,
}: SqlCodeViewerProps) {
  const { t } = useI18n();
  const editable = Boolean(onChange);
  const baseExtensions = useMemo(
    () => [
      ...(documentEngine(dialect)
        ? [javascript(), syntaxHighlighting(documentHighlightStyle), shellMarks]
        : [
            sql({
              dialect: (() => {
                const meta = dialectModule(dialect);
                return meta ? CODEMIRROR_DIALECT[meta.editorDialect] : PostgreSQL;
              })(),
            }),
            syntaxHighlighting(sqlHighlightStyle),
          ]),
      sqlEditorTheme,
      EditorState.phrases.of(editorPhrases(t)),
      EditorView.lineWrapping,
      EditorView.contentAttributes.of({ 'aria-label': ariaLabel ?? 'SQL' }),
      ...(editable
        ? [keymap.of(EDITOR_KEYMAP)]
        : [EditorState.readOnly.of(true), EditorView.editable.of(false)]),
    ],
    [editable, ariaLabel, dialect, t]
  );
  const extensions = useWithCodeText(baseExtensions);
  return (
    <CodeMirror
      value={value}
      theme="none"
      editable={editable}
      basicSetup={{
        lineNumbers,
        foldGutter: false,
        highlightActiveLine: false,
        highlightActiveLineGutter: false,
        autocompletion: false,
        ...BASIC_SETUP_WITHOUT_KEYMAPS,
      }}
      extensions={extensions}
      onChange={onChange}
      className={`text-data ${className ?? ''}`}
    />
  );
}
