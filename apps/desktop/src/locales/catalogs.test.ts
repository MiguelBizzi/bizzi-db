import { describe, expect, test } from 'bun:test';
import { catalogIssues, glossaryIssues } from '@db/i18n/testing';
import { desktopCatalogs } from './index';

describe('desktop catalogs', () => {
  test('are complete, consistent and free of forbidden terms', () => {
    // Developers in Brazil say "schema" and "view" as they are; see docs/localization.md. macOS names its
    // window menu item "Zoom" in every language. "Error" is also the Spanish word. "Host / Endpoint" and "Replica set" are
    // the terms drivers and docs use. "Visual" and "FK" read the same in all three languages. "Tags" is what
    // Brazilian developers say, and Strict, Security definer and Leakproof are SQL clauses shown as written. "Tablespace" and the "unique" constraint kind
    // are SQL terms, and Brazilian developers keep "Schema" in the designer title. The Advisors, Vault and Edge Functions are
    // Supabase's names, and developers say "Logs" and "Backups" in Brazil.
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
          'pending.modeVisual',
          'pending.objects.procedure',
          'table.fkFloater.badge',
          'editor.saved.tags',
          'editor.saved.tagPlaceholder',
          'editor.saved.addTag',
          'routine.noun.procedure',
          'routine.overview.procedureReturns',
          'routine.form.strict',
          'routine.form.securityDefiner',
          'routine.form.leakproof',
          'viewDesigner.noun.view',
          'viewDesigner.kind.view',
          'schema.designer.title',
          'schema.indexDrawer.tablespace',
          'schema.ddl.index.constraintKind.unique',
          'document.kind.view',
          'app.tab.schema',
          'app.tab.view',
          'app.tab.procedure',
          'lib.completion.schema',
          'document.toolbar.filterPlaceholder',
          'platform.storage.bucketList',
          'platform.security.error',
          'platform.dashboard.pages.securityAdvisor',
          'platform.dashboard.pages.performanceAdvisor',
          'platform.dashboard.pages.logs',
          'platform.dashboard.pages.vault',
          'platform.dashboard.pages.functions',
          'platform.dashboard.pages.backups',
          'pending.objects.role',
        ],
      })
    ).toEqual([]);
  });

  test('follow the glossary', () => {
    expect(glossaryIssues([desktopCatalogs])).toEqual([]);
  });
});
