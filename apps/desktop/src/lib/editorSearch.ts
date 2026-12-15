import type { EditorState } from '@codemirror/state';
import { tEn, type T } from '../i18n';
import type { SearchQuery } from '@codemirror/search';

/** Counting stops here so a one-letter query on a huge script stays instant. */
export const MATCH_COUNT_CAP = 1000;

export interface MatchStats {
  total: number;
  /** 1-based index of the match the selection sits on; 0 when the selection is not on a match. */
  current: number;
  capped: boolean;
}

export function matchStats(state: EditorState, query: SearchQuery): MatchStats {
  if (!query.valid) return { total: 0, current: 0, capped: false };
  const { from, to } = state.selection.main;
  const cursor = query.getCursor(state);
  let total = 0;
  let current = 0;
  let capped = false;
  for (let step = cursor.next(); !step.done; step = cursor.next()) {
    if (total === MATCH_COUNT_CAP) {
      capped = true;
      break;
    }
    total += 1;
    if (step.value.from === from && step.value.to === to) current = total;
  }
  return { total, current, capped };
}

export function formatMatchCount(stats: MatchStats, hasQuery: boolean, t: T = tEn): string {
  if (!hasQuery) return '';
  if (stats.total === 0) return t('lib.editorSearch.noResults');
  const more = stats.capped ? '+' : '';
  if (stats.current > 0) {
    return t('lib.editorSearch.position', {
      current: String(stats.current),
      total: String(stats.total),
      more,
    });
  }
  return t('lib.editorSearch.results', { count: stats.total, total: String(stats.total), more });
}
