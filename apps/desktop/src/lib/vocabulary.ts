import type { Paradigm } from '@db/shared';

export interface WorkspaceCopy {
  open: string;
  query: string;
  insert: string;
  insertTitle: string;
}

const COPY: Record<Paradigm, WorkspaceCopy> = {
  relational: {
    open: 'Open a table from the sidebar',
    query: 'Write SQL in a new query tab',
    insert: 'Add Row',
    insertTitle: 'Insert row',
  },
  document: {
    open: 'Open a collection from the sidebar',
    query: 'Write a query in a new query tab',
    insert: 'Add Document',
    insertTitle: 'Insert document',
  },
};

export function workspaceCopy(paradigm: Paradigm): WorkspaceCopy {
  return COPY[paradigm];
}
