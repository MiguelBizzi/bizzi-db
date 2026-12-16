import { tEn, type T } from '../i18n';
import type {
  QueryErrorCategory,
  QueryErrorInfo,
  QueryErrorPosition,
  QueryExecutionResult,
} from '../types';
import { queryErrorText } from './sqlQuery';

const EXCERPT_WIDTH = 120;
const ELLIPSIS = '…';

export function categoryLabel(category: QueryErrorCategory, t: T = tEn): string {
  return t(`errors.query.categories.${category === 'other' ? 'generic' : category}`);
}

export interface ErrorExcerpt {
  lineNumber: number;
  text: string;
  /** 1-based column within `text` that the caret should point at. */
  caretColumn: number;
}

/** The line of `query` the error is on, trimmed to a readable width around the caret. */
export function errorExcerpt(
  query: string,
  position: QueryErrorPosition | undefined
): ErrorExcerpt | null {
  if (!position) return null;
  const line = query.split(/\r?\n/)[position.line - 1];
  if (line === undefined) return null;
  const column = position.column ?? 1;
  if (line.length <= EXCERPT_WIDTH) {
    return { lineNumber: position.line, text: line, caretColumn: column };
  }
  const start = Math.max(0, column - 1 - EXCERPT_WIDTH / 2);
  const end = Math.min(line.length, start + EXCERPT_WIDTH);
  const lead = start > 0 ? ELLIPSIS : '';
  const tail = end < line.length ? ELLIPSIS : '';
  return {
    lineNumber: position.line,
    text: lead + line.slice(start, end) + tail,
    caretColumn: column - start + lead.length,
  };
}

/** Labelled details worth showing under the message, in display order. */
export function errorFacts(info: QueryErrorInfo, t: T = tEn): { label: string; value: string }[] {
  const rows: [string, string | undefined][] = [
    [t('errors.query.facts.detail'), info.detail],
    [t('errors.query.facts.constraint'), info.constraint],
    [t('common.terms.table'), info.table],
    [t('common.terms.column'), info.column],
    [t('common.terms.schema'), info.schema],
  ];
  return rows.flatMap(([label, value]) => (value ? [{ label, value }] : []));
}

/** Plain text of what `QueryErrorCard` shows, for the clipboard. */
export function queryErrorCopyText(result: QueryExecutionResult, t: T = tEn): string {
  const info = result.errorInfo;
  if (!info) return queryErrorText(result.error, t);

  const lines = [
    categoryLabel(info.category, t) +
      (info.code || info.vendorCode != null
        ? ` (${[info.code, info.vendorCode].filter((part) => part != null && part !== '').join(' · ')})`
        : ''),
    info.message,
  ];
  const excerpt = errorExcerpt(result.query, info.position);
  if (info.position && excerpt) {
    const gutter = String(excerpt.lineNumber).length + 3;
    lines.push(
      info.position.column != null
        ? t('errors.query.lineColumn', {
            line: String(info.position.line),
            column: String(info.position.column),
          })
        : t('errors.query.line', { line: String(info.position.line) }),
      `${excerpt.lineNumber} │ ${excerpt.text}`,
      `${' '.repeat(gutter + excerpt.caretColumn - 1)}^`
    );
  }
  for (const fact of errorFacts(info, t)) lines.push(`${fact.label}: ${fact.value}`);
  if (info.hint) lines.push(`${t('errors.query.facts.hint')}: ${info.hint}`);
  return lines.join('\n');
}
