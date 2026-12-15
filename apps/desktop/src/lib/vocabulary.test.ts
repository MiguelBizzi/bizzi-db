import { describe, expect, test } from 'bun:test';
import { workspaceCopy } from './vocabulary';

describe('workspaceCopy', () => {
  test('document wording', () => {
    expect(workspaceCopy('document')).toEqual({
      open: 'Open a collection from the sidebar',
      query: 'Write a query in a new query tab',
      insert: 'Add Document',
      insertTitle: 'Insert document',
    });
  });

  test('relational wording is unchanged', () => {
    expect(workspaceCopy('relational')).toEqual({
      open: 'Open a table from the sidebar',
      query: 'Write SQL in a new query tab',
      insert: 'Add Row',
      insertTitle: 'Insert row',
    });
  });
});
