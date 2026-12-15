import type { T } from '../i18n';

/**
 * CodeMirror looks up each of its own labels and announcements by the English phrase, so these keys
 * must stay exactly as the packages spell them (@codemirror/search, lint, autocomplete, view,
 * commands, language at the pinned versions).
 */
export function editorPhrases(t: T): Record<string, string> {
  return {
    'Go to line': t('editor.phrases.goToLine'),
    go: t('editor.phrases.go'),
    'replaced match on line $': t('editor.phrases.replacedMatchOnLine'),
    'replaced $ matches': t('editor.phrases.replacedMatches'),
    'current match': t('editor.phrases.currentMatch'),
    'on line': t('editor.phrases.onLine'),
    Find: t('editor.phrases.find'),
    Replace: t('editor.phrases.replace'),
    next: t('editor.phrases.next'),
    previous: t('editor.phrases.previous'),
    all: t('editor.phrases.all'),
    'match case': t('editor.phrases.matchCase'),
    regexp: t('editor.phrases.regexp'),
    'by word': t('editor.phrases.byWord'),
    replace: t('editor.phrases.replaceOne'),
    'replace all': t('editor.phrases.replaceAll'),
    close: t('editor.phrases.close'),
    Diagnostics: t('editor.phrases.diagnostics'),
    'No diagnostics': t('editor.phrases.noDiagnostics'),
    Completions: t('editor.phrases.completions'),
    'Control character': t('editor.phrases.controlCharacter'),
    'Selection deleted': t('editor.phrases.selectionDeleted'),
    'Folded lines': t('editor.phrases.foldedLines'),
    'Unfolded lines': t('editor.phrases.unfoldedLines'),
    to: t('editor.phrases.to'),
    'folded code': t('editor.phrases.foldedCode'),
    unfold: t('editor.phrases.unfold'),
    'Fold line': t('editor.phrases.foldLine'),
    'Unfold line': t('editor.phrases.unfoldLine'),
  };
}
