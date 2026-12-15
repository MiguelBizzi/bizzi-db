import { describe, expect, test } from 'bun:test';
import { catalogIssues, glossaryIssues } from '@db/i18n/testing';
import { webCatalogs } from './index';

describe('web catalogs', () => {
  test('are complete, consistent and free of forbidden terms', () => {
    // GitHub is a product name and FAQ is the term developers use in Brazil.
    expect(
      catalogIssues(webCatalogs, {
        allowIdentical: ['common.terms.schema', 'common.terms.view', 'nav.github', 'nav.faq'],
      }),
    ).toEqual([]);
  });

  test('follow the glossary', () => {
    expect(glossaryIssues([webCatalogs])).toEqual([]);
  });
});
