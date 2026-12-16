import { describe, expect, test } from 'bun:test';
import { EditorSelection, EditorState } from '@codemirror/state';
import { SearchQuery } from '@codemirror/search';
import { formatMatchCount, matchStats, MATCH_COUNT_CAP } from './editorSearch';
import { translatorFor } from '../i18n';

const DOC = 'select id from users;\nselect ID from orders;\nselect 1';

function stateAt(cursor: number, doc = DOC) {
  return EditorState.create({ doc, selection: EditorSelection.single(cursor) });
}

describe('matchStats', () => {
  test('counts every match and reports none as current when the cursor is elsewhere', () => {
    const stats = matchStats(stateAt(0), new SearchQuery({ search: 'select' }));
    expect(stats).toEqual({ total: 3, current: 0, capped: false });
  });

  test('marks the match under the selection as current, 1-based', () => {
    const second = DOC.indexOf('select', 1);
    const state = EditorState.create({
      doc: DOC,
      selection: EditorSelection.single(second, second + 'select'.length),
    });
    expect(matchStats(state, new SearchQuery({ search: 'select' })).current).toBe(2);
  });

  test('respects the case-sensitive flag', () => {
    const insensitive = matchStats(stateAt(0), new SearchQuery({ search: 'id' }));
    const sensitive = matchStats(stateAt(0), new SearchQuery({ search: 'id', caseSensitive: true }));
    expect(insensitive.total).toBe(2);
    expect(sensitive.total).toBe(1);
  });

  test('respects whole-word and regexp flags', () => {
    expect(matchStats(stateAt(0), new SearchQuery({ search: 'user', wholeWord: true })).total).toBe(0);
    expect(matchStats(stateAt(0), new SearchQuery({ search: 'user' })).total).toBe(1);
    expect(matchStats(stateAt(0), new SearchQuery({ search: 'ord\\w+', regexp: true })).total).toBe(1);
  });

  test('an empty or invalid query has no matches', () => {
    expect(matchStats(stateAt(0), new SearchQuery({ search: '' })).total).toBe(0);
    expect(matchStats(stateAt(0), new SearchQuery({ search: '(', regexp: true })).total).toBe(0);
  });

  test('stops counting at the cap', () => {
    const doc = 'a'.repeat(MATCH_COUNT_CAP + 50);
    const stats = matchStats(stateAt(0, doc), new SearchQuery({ search: 'a' }));
    expect(stats.total).toBe(MATCH_COUNT_CAP);
    expect(stats.capped).toBe(true);
  });
});

describe('formatMatchCount', () => {
  test('shows position and total', () => {
    expect(formatMatchCount({ total: 12, current: 3, capped: false }, true)).toBe('3 of 12');
  });

  test('shows only the total when no match is selected', () => {
    expect(formatMatchCount({ total: 12, current: 0, capped: false }, true)).toBe('12 results');
    expect(formatMatchCount({ total: 1, current: 0, capped: false }, true)).toBe('1 result');
  });

  test('marks a capped total', () => {
    expect(formatMatchCount({ total: 1000, current: 0, capped: true }, true)).toBe('1000+ results');
  });

  test('says so when a non-empty query finds nothing, and stays blank for an empty one', () => {
    expect(formatMatchCount({ total: 0, current: 0, capped: false }, true)).toBe('No results');
    expect(formatMatchCount({ total: 0, current: 0, capped: false }, false)).toBe('');
  });
});

describe('formatMatchCount localized', () => {
  test('reads in Portuguese', () => {
    const pt = translatorFor('pt-BR').t;
    expect(formatMatchCount({ total: 0, current: 0, capped: false }, true, pt)).toBe('Nenhum resultado');
    expect(formatMatchCount({ total: 5, current: 2, capped: false }, true, pt)).toBe('2 de 5');
    expect(formatMatchCount({ total: 1000, current: 0, capped: true }, true, pt)).toBe('1000+ resultados');
    expect(formatMatchCount({ total: 1, current: 0, capped: false }, true, pt)).toBe('1 resultado');
  });
});

describe('formatMatchCount in Spanish', () => {
  test('reads the position as "3 de 12"', () => {
    const es = translatorFor('es').t;
    expect(formatMatchCount({ total: 12, current: 3, capped: false }, true, es)).toBe('3 de 12');
    expect(formatMatchCount({ total: 12, current: 0, capped: false }, true, es)).toBe('12 resultados');
  });
});
