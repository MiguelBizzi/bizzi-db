import { describe, expect, test } from 'bun:test';
import type { CollectionSchema, DocValue, DocumentPage, FilterClause } from '@db/shared';
import {
  canPageForward,
  findRequestFor,
  collectionIndexesManageable,
  collectionWritable,
  documentSelectionKey,
  retainSelection,
  selectedIndices,
  insertFieldFilter,
  pageErrorResult,
  pageRangeLabel,
  readOnlyBadge,
  selectDocument,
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

describe('selectDocument', () => {
  test('a plain click selects only that document', () => {
    expect(selectDocument(['a', 'b'], 'd', false)).toEqual(['d']);
  });

  test('a modifier click toggles it in the selection', () => {
    expect(selectDocument(['a'], 'c', true)).toEqual(['a', 'c']);
    expect(selectDocument(['a', 'c'], 'a', true)).toEqual(['c']);
  });
});

describe('document selection by id', () => {
  const doc = (id: number): DocValue => ({ t: 'object', entries: [['_id', { t: 'int32', v: String(id) }]] });
  const noId: DocValue = { t: 'object', entries: [['name', { t: 'string', v: 'x' }]] };

  test('selection survives a refresh by id', () => {
    const selected = [documentSelectionKey(doc(2))!];
    const refreshed = [doc(9), doc(1), doc(2)];
    expect(retainSelection(selected, refreshed)).toEqual(selected);
    expect(selectedIndices(selected, refreshed)).toEqual([2]);
  });

  test('selection drops ids missing from the new page', () => {
    const selected = [documentSelectionKey(doc(1))!, documentSelectionKey(doc(2))!];
    expect(retainSelection(selected, [doc(2), doc(3)])).toEqual([documentSelectionKey(doc(2))]);
  });

  test('documents without _id are not selectable', () => {
    expect(documentSelectionKey(noId)).toBeUndefined();
    expect(selectedIndices([documentSelectionKey(doc(1))!], [noId, doc(1)])).toEqual([1]);
  });

  test('keys tell apart ids of different types', () => {
    expect(documentSelectionKey(doc(1))).not.toBe(
      documentSelectionKey({ t: 'object', entries: [['_id', { t: 'int64', v: '1' }]] }),
    );
  });
});

describe('page range', () => {
  test('labels the shown range and the total', () => {
    expect(pageRangeLabel(0, 50, 1234)).toBe('1–50 of 1,234');
    expect(pageRangeLabel(50, 20, null)).toBe('51–70 of many');
    expect(pageRangeLabel(0, 0, 0)).toBe('No documents');
    expect(pageRangeLabel(50, 0, null)).toBe('No more documents');
  });

  test('goes forward while more documents exist', () => {
    expect(canPageForward(0, 50, 50, 120)).toBe(true);
    expect(canPageForward(100, 20, 50, 120)).toBe(false);
    expect(canPageForward(0, 50, 50, null)).toBe(true);
    expect(canPageForward(0, 12, 50, null)).toBe(false);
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
