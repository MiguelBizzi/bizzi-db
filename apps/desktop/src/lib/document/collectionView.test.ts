import { describe, expect, test } from 'bun:test';
import type { CollectionSchema, DocValue, DocumentPage, FilterClause } from '@db/shared';
import { translatorFor } from '../../i18n';
import { formatShell } from './docTree';
import { findCommandText } from './findCommand';
import {
  advancedDraftOnEnable,
  copyQueryFilter,
  gridPage,
  latestRequest,
  disableAdvanced,
  enableAdvanced,
  filterBarShell,
  findRequestFor,
  collectionIndexesManageable,
  collectionWritable,
  documentSelectionKey,
  insertFieldFilter,
  pageErrorResult,
  readOnlyBadge,
} from './collectionView';

describe('collection kinds', () => {
  test('documents are writable only in a plain collection; views and time-series are read-only', () => {
    expect(collectionWritable({ kind: 'collection' })).toBe(true);
    expect(collectionWritable({ kind: 'view' })).toBe(false);
    expect(collectionWritable({ kind: 'timeseries' })).toBe(false);
  });

  test('indexes are managed on collections and time-series (secondary indexes) but not on views', () => {
    expect(collectionIndexesManageable({ kind: 'collection' })).toBe(true);
    expect(collectionIndexesManageable({ kind: 'timeseries' })).toBe(true);
    expect(collectionIndexesManageable({ kind: 'view' })).toBe(false);
  });

  test('the toolbar badge names what is read-only, and a plain collection has none', () => {
    expect(readOnlyBadge({ kind: 'view' })).toBe('Read-only view');
    expect(readOnlyBadge({ kind: 'timeseries' })).toBe('Read-only time series');
    expect(readOnlyBadge({ kind: 'collection' })).toBeNull();
  });
});

describe('insertFieldFilter', () => {
  test('starts a filter when it is empty', () => {
    expect(insertFieldFilter('', 'address.city')).toEqual({ text: '{ "address.city": }', caret: 18 });
    expect(insertFieldFilter('  {}  ', 'age')).toEqual({ text: '{ "age": }', caret: 9 });
  });

  test('adds the field before the closing brace of an existing filter', () => {
    const { text, caret } = insertFieldFilter('{ age: 1 }', 'name');
    expect(text).toBe('{ age: 1, "name": }');
    expect(text.slice(caret)).toBe('}');
  });

  test('replaces text that is not a document', () => {
    expect(insertFieldFilter('age', 'name').text).toBe('{ "name": }');
  });

  test('escapes quotes in the path', () => {
    expect(insertFieldFilter('', 'a"b').text).toBe('{ "a\\"b": }');
  });
});

describe('documentSelectionKey', () => {
  const doc = (id: number): DocValue => ({ t: 'object', entries: [['_id', { t: 'int32', v: String(id) }]] });

  test('a document without _id has no key', () => {
    expect(documentSelectionKey({ t: 'object', entries: [['name', { t: 'string', v: 'x' }]] })).toBeUndefined();
  });

  test('keys tell apart ids of different types', () => {
    expect(documentSelectionKey(doc(1))).not.toBe(
      documentSelectionKey({ t: 'object', entries: [['_id', { t: 'int64', v: '1' }]] }),
    );
  });
});

describe('pageErrorResult', () => {
  const failed = (patch: Partial<DocumentPage>): DocumentPage => ({
    documents: [],
    executionTimeMs: 3,
    error: 'bad',
    ...patch,
  });

  test('is null for a page without an error', () => {
    expect(pageErrorResult(failed({ error: null }), { filter: '', projection: '', sort: '' })).toBeNull();
  });

  test('points the excerpt at the only input that has text', () => {
    const result = pageErrorResult(failed({}), { filter: '{ a: }', projection: '', sort: ' ' });
    expect(result?.query).toBe('{ a: }');
    expect(result?.error).toBe('bad');
  });

  test('shows no excerpt when several inputs have text', () => {
    const result = pageErrorResult(failed({}), { filter: '{a: 1}', projection: '{b: 1}', sort: '' });
    expect(result?.query).toBe('');
  });
});

describe('findRequestFor', () => {
  const collection = { database: 'shop', name: 'users' } as CollectionSchema;
  const filters: FilterClause[] = [{ id: 'f1', column: 'age', operator: '>', value: '30', enabled: true }];
  const query = { connectionId: 'c1', limit: 50, skip: 100, filters, filterTypes: { age: ['int'] } };

  test('grid filters travel with their types and the raw filter stays empty', () => {
    expect(findRequestFor(collection, query, { enabled: false, text: '{ age: 1 }' })).toEqual({
      connectionId: 'c1',
      ns: { database: 'shop', collection: 'users' },
      filter: '',
      projection: '',
      sort: '',
      limit: 50,
      skip: 100,
      filters,
      filterTypes: { age: ['int'] },
    });
  });

  test('advanced filter replaces grid filters in the request', () => {
    const request = findRequestFor(collection, query, { enabled: true, text: '{ age: { $gt: 30 } }' });
    expect(request.filter).toBe('{ age: { $gt: 30 } }');
    expect(request.filters).toEqual([]);
    expect(request.filterTypes).toEqual({});
  });

  test('grid request never carries projection or sort', () => {
    for (const enabled of [false, true]) {
      const request = findRequestFor(collection, query, { enabled, text: '{}' });
      expect(request.projection).toBe('');
      expect(request.sort).toBe('');
    }
  });
});

describe('Advanced and the filter bar', () => {
  const bar: FilterClause[] = [{ id: 'f1', column: 'age', operator: '>', value: '30', enabled: true }];
  const toShell = async (filters: FilterClause[]) => `{\n  "${filters[0].column}": 1\n}`;

  test('the filter bar as shell text; nothing when it has no conditions or they come to {}', async () => {
    expect(await filterBarShell(bar, toShell)).toBe('{\n  "age": 1\n}');
    expect(await filterBarShell([], toShell)).toBe('');
    expect(await filterBarShell(bar, async () => ' {} ')).toBe('');
  });

  test('a draft the user wrote is kept; an empty one takes the filter bar conditions', async () => {
    expect(await advancedDraftOnEnable('{ "x": 2 }', bar, toShell)).toBe('{ "x": 2 }');
    expect(await advancedDraftOnEnable('  ', bar, toShell)).toBe('{\n  "age": 1\n}');
  });

  test('a conversion failure reaches the caller, which reports it', async () => {
    const failing = () => Promise.reject(new Error('bad'));
    await expect(advancedDraftOnEnable('', bar, failing)).rejects.toThrow('bad');
  });

  test('only the latest request counts', () => {
    const requests = latestRequest();
    const first = requests.next();
    expect(requests.isLatest(first)).toBe(true);
    const second = requests.next();
    expect(requests.isLatest(first)).toBe(false);
    expect(requests.isLatest(second)).toBe(true);
  });

  test('turning Advanced on applies its draft at once; turning it off keeps the draft', () => {
    const off = { enabled: false, draft: '', applied: '', revision: 2 };
    const on = enableAdvanced(off, '{ "a": 1 }');
    expect(on).toEqual({ enabled: true, draft: '{ "a": 1 }', applied: '{ "a": 1 }', revision: 3 });
    expect(enableAdvanced(on, '{}')).toBe(on);
    const back = disableAdvanced(on);
    expect(back).toEqual({ enabled: false, draft: '{ "a": 1 }', applied: '{ "a": 1 }', revision: 4 });
    expect(disableAdvanced(back)).toBe(back);
  });
});

describe('copyQueryFilter', () => {
  const url: DocValue = {
    t: 'object',
    entries: [['url', { t: 'regex', pattern: '^http://x', options: 's' }]],
  };
  const bar: FilterClause[] = [{ id: 'f1', column: 'url', operator: 'LIKE', value: 'http://x%', enabled: true }];
  const barToPaste = async () => formatShell(url, { forPaste: true });
  const draftToPaste = async () => formatShell(url, { forPaste: true });

  test('the filter bar copies as text mongosh reads, a slash in a pattern included', async () => {
    const filter = await copyQueryFilter({ enabled: false, draft: '' }, bar, barToPaste, draftToPaste);
    expect(findCommandText('pages', filter)).toBe(
      'db.getCollection("pages").find({\n  "url": /^http:\\/\\/x/s\n})',
    );
  });

  test('the Advanced draft is rewritten for pasting, or copied as typed when it does not parse', async () => {
    const advanced = { enabled: true, draft: '{ url: /x/ }' };
    expect(await copyQueryFilter(advanced, bar, barToPaste, draftToPaste)).toBe(
      '{\n  "url": /^http:\\/\\/x/s\n}',
    );
    const unparsed = () => Promise.reject(new Error('bad'));
    expect(await copyQueryFilter(advanced, bar, barToPaste, unparsed)).toBe('{ url: /x/ }');
    expect(await copyQueryFilter({ enabled: true, draft: '  ' }, bar, barToPaste, unparsed)).toBe('');
  });
});

describe('gridPage', () => {
  const loaded = {
    page: { documents: [{ t: 'null' }] as DocValue[], total: 107, executionTimeMs: 1 } as DocumentPage,
    request: { limit: 50, skip: 100 },
    filters: [],
    revision: 2,
    advancedRevision: 1,
  };

  test('describes the loaded page to the grid', () => {
    expect(gridPage(loaded, 1)).toEqual({
      total: 107,
      loadedPage: { limit: 50, offset: 100, filters: [], rowCount: 1, revision: 2 },
    });
  });

  test('says nothing about a page loaded for another Advanced filter', () => {
    expect(gridPage(loaded, 2)).toEqual({});
    expect(gridPage(null, 0)).toEqual({});
  });

  test('a failed or uncounted page has no total, and a failed one is not a page', () => {
    expect(gridPage({ ...loaded, page: { ...loaded.page, total: null } }, 1).total).toBeUndefined();
    const failed = { ...loaded, page: { documents: [], executionTimeMs: 0, error: 'no' } };
    expect(gridPage(failed, 1).loadedPage).toBeUndefined();
  });
});

describe('readOnlyBadge localized', () => {
  test('names what is read-only in the reader locale', () => {
    expect(readOnlyBadge({ kind: 'view' }, translatorFor('pt-BR').t)).toBe('View somente leitura');
    expect(readOnlyBadge({ kind: 'timeseries' }, translatorFor('es').t)).toBe('Serie temporal de solo lectura');
  });
});
