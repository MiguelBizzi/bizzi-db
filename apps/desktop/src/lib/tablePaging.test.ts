import { describe, expect, test } from 'bun:test';
import type { FilterClause } from '../types';
import {
  estimatedRows,
  loadedPageNumber,
  observePage,
  pagerView,
  redirectPage,
  rowsScope,
  settlePage,
  type LoadedPage,
  type RowsSeen,
} from './tablePaging';

const SIZE = 50;

const loaded = (page: number, rowCount: number, limit = SIZE, revision = 0): LoadedPage => ({
  limit,
  offset: (page - 1) * limit,
  filters: [],
  rowCount,
  revision,
});

const see = (...pages: LoadedPage[]) =>
  pages.reduce<RowsSeen | null>((seen, page) => observePage(seen, page, 't'), null);

const at = (
  page: number,
  options: { rows?: number | null; seen?: RowsSeen | null; estimate?: number; exact?: number; pageSize?: number },
) => ({
  page,
  pageSize: options.pageSize ?? SIZE,
  rows: options.rows ?? null,
  seen: options.seen ?? null,
  estimate: options.estimate ?? -1,
  exact: options.exact,
});

describe('unknown count', () => {
  test('a full first page may have another after it', () => {
    const view = pagerView(at(1, { rows: 50, seen: see(loaded(1, 50)) }));
    expect(view).toEqual({
      total: null, pageCount: null, rangeStart: 1, rangeEnd: 50, emptyPage: false, hasNext: true,
    });
  });

  test('a short page is the end', () => {
    const view = pagerView(at(1, { rows: 12, seen: see(loaded(1, 12)) }));
    expect(view).toMatchObject({ total: 12, pageCount: 1, rangeStart: 1, rangeEnd: 12, hasNext: false });
  });

  test('a page still loading is not a short one', () => {
    const view = pagerView(at(2, { seen: see(loaded(1, 50)) }));
    expect(view).toMatchObject({ total: null, pageCount: null, emptyPage: false });
    expect(redirectPage(at(2, { seen: see(loaded(1, 50)) }))).toBeNull();
  });

  test('the end stays known on the pages before it', () => {
    const seen = see(loaded(1, 50), loaded(2, 50), loaded(3, 7), loaded(2, 50));
    expect(pagerView(at(2, { rows: 50, seen }))).toMatchObject({ total: 107, pageCount: 3, hasNext: true });
  });
});

describe('estimate too low', () => {
  const estimate = 98_775;

  test('the last estimated page is not the end while it is full', () => {
    const view = pagerView(at(1976, { rows: 50, seen: see(loaded(1976, 50)), estimate }));
    expect(view).toMatchObject({ total: null, pageCount: null, rangeStart: 98_751, rangeEnd: 98_800, hasNext: true });
  });

  test('pages past it are labelled without the estimate', () => {
    const view = pagerView(at(2000, { rows: 50, seen: see(loaded(1999, 50), loaded(2000, 50)), estimate }));
    expect(view).toMatchObject({ total: null, pageCount: null, rangeStart: 99_951, rangeEnd: 100_000, hasNext: true });
  });

  test('a count lowered on a later page keeps the page', () => {
    const seen = see(loaded(2000, 50));
    expect(pagerView(at(2000, { rows: 50, seen, estimate: 100_000 }))).toMatchObject({ total: 100_000, pageCount: 2000 });
    expect(redirectPage(at(2000, { rows: 50, seen, estimate }))).toBeNull();
    expect(pagerView(at(2000, { rows: 50, seen, estimate }))).toMatchObject({ rangeStart: 99_951, total: null });
  });

  test('an estimate of zero does not hide the rows', () => {
    expect(pagerView(at(1, { rows: 50, seen: see(loaded(1, 50)), estimate: 0 }))).toMatchObject({
      total: null, rangeEnd: 50, hasNext: true,
    });
    expect(pagerView(at(1, { estimate: 0 })).total).toBeNull();
  });
});

describe('estimate too high', () => {
  test('is dropped once a short page is loaded', () => {
    const view = pagerView(at(3, { rows: 7, seen: see(loaded(3, 7)), estimate: 5000 }));
    expect(view).toMatchObject({ total: 107, pageCount: 3, rangeEnd: 107, hasNext: false });
  });

  test('an empty page after the last full one goes back to it', () => {
    const seen = see(loaded(2, 50), loaded(3, 0));
    expect(redirectPage(at(3, { rows: 0, seen, estimate: 5000 }))).toBe(2);
    const back = observePage(seen, loaded(2, 50), 't');
    expect(pagerView(at(2, { rows: 50, seen: back, estimate: 5000 }))).toMatchObject({
      total: 100, pageCount: 2, hasNext: false,
    });
  });

  test('an empty page far past the end stays, says so and offers no next page', () => {
    const seen = see(loaded(1, 50), loaded(100, 0));
    const input = at(100, { rows: 0, seen, estimate: 5000 });
    expect(redirectPage(input)).toBeNull();
    expect(pagerView(input)).toMatchObject({ total: null, pageCount: null, emptyPage: true, hasNext: false });
    const before = observePage(seen, loaded(99, 50), 't');
    expect(pagerView(at(99, { rows: 50, seen: before, estimate: 5000 }))).toMatchObject({
      total: 4950, pageCount: 99, hasNext: false,
    });
  });

  test('after the table shrinks, an empty page goes to the last estimated one', () => {
    const seen = see(loaded(40, 50), loaded(40, 0));
    expect(redirectPage(at(40, { rows: 0, seen, estimate: 0 }))).toBe(1);
    expect(redirectPage(at(40, { rows: 0, seen, estimate: 120 }))).toBe(3);
  });

  test('going back never repeats when every page turns out empty', () => {
    let seen = see(loaded(29, 50), loaded(30, 0));
    let page: number | null = redirectPage(at(30, { rows: 0, seen, estimate: 5000 }));
    let requests = 0;
    while (page !== null && requests < 10) {
      requests += 1;
      seen = observePage(seen, loaded(page, 0), 't');
      page = redirectPage(at(page, { rows: 0, seen, estimate: 5000 }));
    }
    expect(requests).toBe(1);
  });
});

describe('estimate exactly right on a multiple of the page size', () => {
  test('one more page is offered, and coming back settles the end', () => {
    const seen = see(loaded(2, 50));
    expect(pagerView(at(2, { rows: 50, seen, estimate: 100 }))).toMatchObject({ total: 100, pageCount: 2, hasNext: true });
    expect(pagerView(at(3, { seen, estimate: 100 }))).toMatchObject({ total: null, pageCount: null });
    const after = observePage(seen, loaded(3, 0), 't');
    expect(redirectPage(at(3, { rows: 0, seen: after, estimate: 100 }))).toBe(2);
    expect(pagerView(at(2, { rows: 50, seen: after, estimate: 100 })).hasNext).toBe(false);
  });
});

describe('exact counts', () => {
  test('decide the pages on their own', () => {
    expect(pagerView(at(2, { exact: 100, rows: 50, seen: see(loaded(2, 50)) }))).toEqual({
      total: 100, pageCount: 2, rangeStart: 51, rangeEnd: 100, emptyPage: false, hasNext: false,
    });
    expect(pagerView(at(1, { exact: 1234, pageSize: 100 }))).toMatchObject({
      total: 1234, pageCount: 13, rangeStart: 1, rangeEnd: 100, hasNext: true,
    });
    expect(pagerView(at(1, { exact: 0 }))).toMatchObject({ total: 0, pageCount: 1, rangeStart: 0, rangeEnd: 0, hasNext: false });
  });

  test('a page past them goes to the last one', () => {
    expect(redirectPage(at(5, { exact: 120, rows: 0 }))).toBe(3);
    expect(redirectPage(at(5, { exact: 0, rows: 0 }))).toBe(1);
    expect(redirectPage(at(3, { exact: 120, rows: 20 }))).toBeNull();
  });
});

test('an empty table has no rows, whatever the estimate', () => {
  const input = at(1, { rows: 0, seen: see(loaded(1, 0)), estimate: 300 });
  expect(pagerView(input)).toEqual({
    total: 0, pageCount: 1, rangeStart: 0, rangeEnd: 0, emptyPage: false, hasNext: false,
  });
  expect(redirectPage(input)).toBeNull();
});

describe('what was learned is dropped', () => {
  test('when the same page is loaded again', () => {
    const seen = see(loaded(1, 50), loaded(2, 7), loaded(1, 50), loaded(1, 50));
    expect(pagerView(at(1, { rows: 50, seen }))).toMatchObject({ total: null, hasNext: true });
    const grown = see(loaded(2, 7), loaded(2, 50));
    expect(pagerView(at(2, { rows: 50, seen: grown }))).toMatchObject({ total: null, hasNext: true });
  });

  test('when a refresh lands on another page', () => {
    const before = see(loaded(2, 50), loaded(3, 0), loaded(1, 50));
    expect(pagerView(at(1, { rows: 50, seen: before })).total).toBe(100);
    const after = observePage(before, loaded(2, 50, SIZE, 1), 't');
    expect(pagerView(at(2, { rows: 50, seen: after, estimate: 100 }))).toMatchObject({ hasNext: true });
    expect(pagerView(at(2, { rows: 50, seen: after }))).toMatchObject({ total: null, hasNext: true });
  });

  test('when the table, the filters or the page size change', () => {
    const filter: FilterClause = { id: 'f', column: 'a', operator: '=', value: '1', enabled: true };
    const page = { limit: 50, filters: [], revision: 0 };
    const scopes = [
      rowsScope('t', page),
      rowsScope('u', page),
      rowsScope('t', { ...page, limit: 100 }),
      rowsScope('t', { ...page, filters: [filter] }),
    ];
    expect(new Set(scopes).size).toBe(4);
    expect(rowsScope('t', { ...page, filters: [{ ...filter, enabled: false }] })).toBe(scopes[0]);
    const seen = observePage(see(loaded(1, 50), loaded(2, 7)), loaded(1, 100, 100), 'other');
    expect(pagerView(at(1, { rows: 100, seen, pageSize: 100 }))).toMatchObject({ total: null, hasNext: true });
  });

  test('when a newer page contradicts it', () => {
    const grown = see(loaded(3, 7), loaded(2, 50), loaded(3, 50));
    expect(pagerView(at(3, { rows: 50, seen: grown }))).toMatchObject({ total: null, hasNext: true });
    const shrunk = see(loaded(3, 50), loaded(2, 9));
    expect(pagerView(at(2, { rows: 9, seen: shrunk }))).toMatchObject({ total: 59, hasNext: false });
  });
});

describe('settling on a page', () => {
  /** Pages through `answer`, which gives the rows of a page or null when its load fails. */
  function open(answer: (page: number, request: number) => number | null, start: { page: number; estimate: number; exact?: number }) {
    let shown: LoadedPage | null = null;
    let seen: RowsSeen | null = null;
    let from: LoadedPage | undefined;
    let page = start.page;
    let requests = 0;
    const input = () => at(page, {
      rows: shown && loadedPageNumber(shown) === page ? shown.rowCount : null,
      seen,
      estimate: start.estimate,
      exact: start.exact,
    });
    const load = (next: number) => {
      page = next;
      for (let loading = true; loading && requests < 20; ) {
        requests += 1;
        const rows = answer(page, requests);
        if (rows !== null) {
          shown = loaded(page, rows);
          seen = observePage(seen, shown, 't');
        }
        loading = false;
        for (let step = shown && settlePage(input(), shown, from); step; ) {
          page = step.page;
          if (step.load) {
            from = shown!;
            loading = true;
            break;
          }
          step = settlePage(input(), shown!, from);
        }
      }
      return { page, requests, view: pagerView(input()) };
    };
    return load;
  }

  test('a page that fails to load gives the controls back to the one on screen', () => {
    const load = open((page) => (page === 2 ? null : 50), { page: 1, estimate: -1 });
    load(1);
    expect(load(2)).toMatchObject({ page: 1, requests: 2, view: { rangeStart: 1, rangeEnd: 50, hasNext: true } });
  });

  test('a page size that fails to load goes back too', () => {
    const shown = loaded(3, 50);
    expect(settlePage(at(1, { pageSize: 100 }), shown, undefined)).toEqual({ page: 3, pageSize: 50, load: false });
  });

  test('a page past the end takes one more request', () => {
    const load = open((page) => (page <= 2 ? 50 : 0), { page: 1, estimate: 5000 });
    load(1);
    load(2);
    expect(load(3)).toMatchObject({ page: 2, requests: 4, view: { total: 100, hasNext: false } });
  });

  test('a failed way back is not tried again', () => {
    for (const exact of [undefined, 100]) {
      const load = open((page, request) => (request > 3 ? null : page <= 2 ? 50 : 0), { page: 1, estimate: 5000, exact });
      load(1);
      load(2);
      expect(load(3)).toMatchObject({ page: 3, requests: 4, view: { emptyPage: true, hasNext: false } });
    }
  });
});

test('the number of a loaded page comes from its offset', () => {
  expect(loadedPageNumber(loaded(7, 50))).toBe(7);
});

test('a table estimate says nothing about its filtered rows', () => {
  expect(estimatedRows(900, { filtered: false, otherRows: false })).toBe(900);
  expect(estimatedRows(900, { filtered: true, otherRows: false })).toBe(-1);
});

test('rows of other filters are not described by the table estimate', () => {
  const estimate = estimatedRows(98_775, { filtered: false, otherRows: true });
  expect(pagerView(at(1, { estimate }))).toMatchObject({ total: null, pageCount: null, rangeEnd: 0, hasNext: false });
});
