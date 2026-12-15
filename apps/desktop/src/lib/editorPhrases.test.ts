import { describe, expect, test } from 'bun:test';
import { translatorFor } from '../i18n';
import { editorPhrases } from './editorPhrases';

const EXPECTED_PHRASES = [
  'Go to line',
  'go',
  'replaced match on line $',
  'replaced $ matches',
  'current match',
  'on line',
  'Find',
  'Replace',
  'next',
  'previous',
  'all',
  'match case',
  'regexp',
  'by word',
  'replace',
  'replace all',
  'close',
  'Diagnostics',
  'No diagnostics',
  'Completions',
  'Control character',
  'Selection deleted',
  'Folded lines',
  'Unfolded lines',
  'to',
  'folded code',
  'unfold',
  'Fold line',
  'Unfold line',
];

describe('editorPhrases', () => {
  test('covers every phrase CodeMirror asks for', () => {
    expect(Object.keys(editorPhrases(translatorFor('en').t)).sort()).toEqual([...EXPECTED_PHRASES].sort());
  });

  test('English hands CodeMirror its own phrases back', () => {
    const phrases = editorPhrases(translatorFor('en').t);
    for (const [phrase, text] of Object.entries(phrases)) expect(text).toBe(phrase);
  });

  for (const locale of ['pt-BR', 'es'] as const) {
    test(`${locale} translates every phrase`, () => {
      for (const [phrase, text] of Object.entries(editorPhrases(translatorFor(locale).t))) {
        expect(text).not.toBe('');
        expect(text).not.toBe(phrase);
      }
    });
  }
});
