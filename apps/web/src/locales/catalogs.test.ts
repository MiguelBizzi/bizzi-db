import { describe, expect, test } from 'bun:test';
import { catalogIssues, glossaryIssues } from '@db/i18n/testing';
import { desktopCatalogs } from '../../../desktop/src/locales';
import { webCatalogs } from './index';

describe('web catalogs', () => {
  test('are complete, consistent and free of forbidden terms', () => {
    // Product names, FAQ (the term developers use in Brazil) and platform requirements read the same.
    expect(
      catalogIssues(webCatalogs, {
        allowIdentical: [
          'common.terms.schema',
          'common.terms.view',
          'nav.github',
          'nav.faq',
          'hero.stack',
          'cta.platforms.linux',
          'cta.requirements.windows',
          'cta.requirements.linux',
        ],
      }),
    ).toEqual([]);
  });

  test('follow the glossary, on the site and against the desktop app', () => {
    expect(glossaryIssues([webCatalogs, desktopCatalogs])).toEqual([]);
  });
});
