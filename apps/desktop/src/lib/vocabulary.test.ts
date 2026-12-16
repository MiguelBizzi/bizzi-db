import { describe, expect, test } from 'bun:test';
import { translatorFor } from '../i18n';
import { workspaceCopy } from './vocabulary';

describe('workspaceCopy', () => {
  test('document wording', () => {
    expect(workspaceCopy('document')).toEqual({
      open: 'Open a collection from the sidebar',
      query: 'Write a query in a new query tab',
      insert: 'Add Document',
      insertTitle: 'Insert document',
      title: 'Add document',
      closeLabel: 'Close insert document',
      insertFailed: 'Failed to insert document',
      insertHint: 'Add a document',
      subtitle: 'Pick a collection from the explorer, or start a query to inspect this database.',
      searchPlaceholder: 'Search data in documents...',
      refresh: 'Refresh Collection',
    });
  });

  test('translates the wording', () => {
    expect(workspaceCopy('relational', translatorFor('es').t).insert).toBe('Agregar fila');
    expect(workspaceCopy('document', translatorFor('pt-BR').t).insert).toBe('Adicionar documento');
  });

  test('relational wording is unchanged', () => {
    expect(workspaceCopy('relational')).toEqual({
      open: 'Open a table from the sidebar',
      query: 'Write SQL in a new query tab',
      insert: 'Add Row',
      insertTitle: 'Insert row',
      title: 'Add row',
      closeLabel: 'Close insert row',
      insertFailed: 'Failed to insert row',
      insertHint: 'Add a row',
      subtitle: 'Pick a table from the explorer, or start a SQL query to inspect this database.',
      searchPlaceholder: 'Search data in rows...',
      refresh: 'Refresh Table',
    });
  });
});
