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

  test('keep the English wording the apps already show', () => {
    expect(commonCatalogs.en.terms.pendingChanges).toBe('Pending Changes');
    expect(commonCatalogs.en.actions.keyboardShortcuts).toBe('Keyboard Shortcuts');
    expect(commonCatalogs.en.actions.whatsNew).toBe("What's New");
  });
});
