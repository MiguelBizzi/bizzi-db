import { describe, expect, test } from 'bun:test';
import { translatorFor } from '../i18n';
import { editorPhrases } from './editorPhrases';

describe('editorPhrases', () => {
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
