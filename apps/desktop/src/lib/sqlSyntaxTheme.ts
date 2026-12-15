import { HighlightStyle, type TagStyle } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';

// Colours come from the --syntax-* variables in index.css so the editor follows
// the app's light/dark theme without a second palette to keep in sync.
export const SYNTAX_RULES: TagStyle[] = [
  { tag: t.keyword, color: 'var(--syntax-keyword)', fontWeight: '500' },
  { tag: [t.string, t.special(t.string)], color: 'var(--syntax-string)' },
  { tag: [t.number, t.bool, t.null], color: 'var(--syntax-constant)' },
  { tag: t.standard(t.name), color: 'var(--syntax-function)' },
  { tag: t.typeName, color: 'var(--syntax-type)' },
  { tag: t.operator, color: 'var(--syntax-operator)' },
  { tag: [t.punctuation, t.paren, t.squareBracket, t.brace], color: 'var(--syntax-punctuation)' },
  { tag: [t.lineComment, t.blockComment], color: 'var(--syntax-comment)', fontStyle: 'italic' },
  { tag: t.invalid, color: 'var(--destructive)' },
];

export const sqlHighlightStyle = HighlightStyle.define(SYNTAX_RULES);

// The JavaScript grammar tags object keys, calls and regex literals, which SQL never produces.
export const documentHighlightStyle = HighlightStyle.define([
  ...SYNTAX_RULES,
  { tag: t.propertyName, color: 'var(--syntax-type)' },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: 'var(--syntax-function)' },
  { tag: t.regexp, color: 'var(--syntax-string)' },
  { tag: t.definition(t.variableName), color: 'var(--syntax-function)' },
]);
