import { describe, expect, test } from 'bun:test';
import { catalogIssues, glossaryIssues } from '@db/i18n/testing';
import { desktopCatalogs } from './index';

describe('desktop catalogs', () => {
  test('are complete, consistent and free of forbidden terms', () => {
    // Developers in Brazil say "schema" and "view" as they are; see docs/localization.md. macOS names its
    // window menu item "Zoom" in every language. "Error" is also the Spanish word. "Host / Endpoint" and "Replica set" are
    // the terms drivers and docs use.
    expect(
      catalogIssues(desktopCatalogs, {
        allowIdentical: [
          'common.terms.schema',
          'common.terms.view',
          'menu.predefined.zoom',
          'errors.query.categories.generic',
          'shell.sidebar.schema',
          'shell.sidebar.viewBadge',
          'shell.sidebar.procedureKind',
          'connection.host',
          'connection.params.replicaSet',
        ],
      })
    ).toEqual([]);
  });

  test('follow the glossary', () => {
    expect(glossaryIssues([desktopCatalogs])).toEqual([]);
  });
});
