import type { Paradigm } from '@db/shared';

export interface WorkspaceCopy {
  open: string;
  query: string;
  insert: string;
  insertTitle: string;
  title: string;
  closeLabel: string;
  insertFailed: string;
  insertHint: string;
  subtitle: string;
  searchPlaceholder: string;
  refresh: string;
}

const COPY: Record<Paradigm, WorkspaceCopy> = {
  relational: {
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
  },
  document: {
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
  },
};

export function workspaceCopy(paradigm: Paradigm): WorkspaceCopy {
  return COPY[paradigm];
}
