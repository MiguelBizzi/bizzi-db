import { describe, expect, test } from 'bun:test';
import { catalogIssues, glossaryIssues } from '../testing';
import { commonCatalogs } from './index';

describe('common catalogs', () => {
  test('are complete, consistent and free of forbidden terms', () => {
    expect(catalogIssues(commonCatalogs, { allowIdentical: ['terms.schema', 'terms.view'] })).toEqual([]);
  });

  test('follow the glossary', () => {
    expect(glossaryIssues([commonCatalogs])).toEqual([]);
  });
});
