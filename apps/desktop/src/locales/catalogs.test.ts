import { describe, expect, test } from 'bun:test';
import { catalogIssues, glossaryIssues } from '@db/i18n/testing';
import { desktopCatalogs } from './index';

describe('desktop catalogs', () => {
  test('are complete, consistent and free of forbidden terms', () => {
    // Developers in Brazil say "schema" and "view" as they are; see docs/localization.md.
    expect(catalogIssues(desktopCatalogs, { allowIdentical: ['common.terms.schema', 'common.terms.view'] })).toEqual([]);
  });

  test('follow the glossary', () => {
    expect(glossaryIssues([desktopCatalogs])).toEqual([]);
  });
});
