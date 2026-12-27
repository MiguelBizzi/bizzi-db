import type { FilterClause } from '../types';
import { knownRowCount } from './format';
import { activeFilters, filtersKey } from './tableFilters';

/** The page a grid's rows came from. Every answer from the server is a new object, even for the same page. */
export interface LoadedPage {
  limit: number;
  offset: number;
  filters: FilterClause[];
  /** Rows the server returned, before any staged change. */
  rowCount: number;
  /** Changes whenever the table's rows were refreshed, even by a load that failed. */
  revision: number;
}

/** What the pages loaded so far prove about a table's size; the end is known once both bounds meet. */
export interface RowsSeen {
  scope: string;
  offset: number;
  atLeast: number;
  /** Infinity until a page that is not full is loaded. */
  atMost: number;
}

export interface PagerInput {
  page: number;
  pageSize: number;
  /** Rows the server returned for `page`; null while they are not loaded. */
  rows: number | null;
  seen: RowsSeen | null;
  /** A count of exactly these rows. */
  exact?: number;
  /** The server's guess; negative when it has none. */
  estimate: number;
}

export interface PagerView {
  /** null when the end is not known. */
  total: number | null;
  pageCount: number | null;
  rangeStart: number;
  rangeEnd: number;
  /** A page past the end, which says nothing about the pages before it. */
  emptyPage: boolean;
  hasNext: boolean;
}

/** Pages with the same scope are pages of the same rows. */
export function rowsScope(
  tableId: string,
  { limit, filters, revision }: Pick<LoadedPage, 'limit' | 'filters' | 'revision'>
): string {
  return JSON.stringify([tableId, limit, filtersKey(activeFilters(filters)), revision]);
}

export function loadedPageNumber({ limit, offset }: Pick<LoadedPage, 'limit' | 'offset'>): number {
  return Math.floor(offset / limit) + 1;
}

/**
 * The table's estimate, when it is about the rows on screen. `otherRows` are rows loaded for other
 * filters: panes share a table's rows, and a filter change that fails to load leaves the old ones.
 */
export function estimatedRows(
  rowCount: number,
  { filtered, otherRows }: { filtered: boolean; otherRows: boolean }
): number {
  return filtered || otherRows ? -1 : rowCount;
}

/**
 * Adds a loaded page to what is known. Moving between pages always changes the offset, so the
 * same offset again is a refresh, and nothing learned before it still holds. A refresh that overtakes
 * a page change lands on another offset; its `revision` tells it apart.
 */
export function observePage(previous: RowsSeen | null, page: LoadedPage, tableId: string): RowsSeen {
  const { offset, limit, rowCount } = page;
  const scope = rowsScope(tableId, page);
  const kept = previous && previous.scope === scope && previous.offset !== offset ? previous : null;
  const atLeast = kept?.atLeast ?? 0;
  const atMost = kept?.atMost ?? Infinity;
  const end = offset + rowCount;
  if (rowCount === 0) {
    const shrunk = atLeast > offset;
    return shrunk
      ? { scope, offset, atLeast: 0, atMost: offset }
      : { scope, offset, atLeast, atMost: Math.min(atMost, offset) };
  }
  if (rowCount < limit) return { scope, offset, atLeast: end, atMost: end };
  return { scope, offset, atLeast: Math.max(atLeast, end), atMost: atMost < end ? Infinity : atMost };
}

function pagesOf(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize));
}

function knownEnd({ exact, seen }: PagerInput): number | null {
  if (exact !== undefined) return exact;
  return seen && seen.atLeast === seen.atMost ? seen.atLeast : null;
}

/** The estimate, unless the loaded pages or the page on screen prove it wrong. */
function plausibleEstimate({ page, pageSize, rows, seen, estimate }: PagerInput): number | null {
  const count = knownRowCount(estimate);
  if (count === null || (count === 0 && rows === null)) return null;
  if (seen && (count < seen.atLeast || count > seen.atMost)) return null;
  return page > pagesOf(count, pageSize) ? null : count;
}

export function pagerView(input: PagerInput): PagerView {
  const { page, pageSize, rows, exact } = input;
  const end = knownEnd(input);
  const total = end ?? plausibleEstimate(input);
  const pages = total === null ? null : pagesOf(total, pageSize);
  const start = (page - 1) * pageSize;
  const rangeEnd =
    rows !== null && exact === undefined
      ? start + rows
      : Math.min(page * pageSize, total ?? start);
  let hasNext = pages !== null && page < pages;
  if (end === null && rows !== null) hasNext = rows >= pageSize;
  return {
    total,
    pageCount: pages !== null && page <= pages ? pages : null,
    rangeStart: total === 0 ? 0 : start + 1,
    rangeEnd,
    emptyPage: rows === 0 && page > 1,
    hasNext,
  };
}

/** Where to go from a page past the end, or null to stay. */
export function redirectPage(input: PagerInput): number | null {
  const { page, pageSize, rows, exact, estimate } = input;
  if (exact === undefined && rows !== 0) return null;
  const last = knownEnd(input) ?? knownRowCount(estimate);
  if (last === null) return null;
  const target = pagesOf(last, pageSize);
  return target < page ? target : null;
}

/**
 * Where the controls go once loading ends, or null when they match the rows of `shown`. A page that
 * failed to load leaves another one on screen, which needs no request. `redirectedFrom` is the answer
 * the last redirect left: when the page it went to fails to load, the same answer must not send it again.
 */
export function settlePage(
  input: PagerInput,
  shown: LoadedPage,
  redirectedFrom: LoadedPage | undefined
): { page: number; pageSize: number; load: boolean } | null {
  const number = loadedPageNumber(shown);
  if (shown.limit !== input.pageSize || number !== input.page) {
    return { page: number, pageSize: shown.limit, load: false };
  }
  const page = redirectedFrom === shown ? null : redirectPage(input);
  return page === null ? null : { page, pageSize: input.pageSize, load: true };
}
