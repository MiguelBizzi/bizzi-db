export const showcase = {
  kicker: 'Product showcase',
  title: 'The same workspace as the desktop app',
  intro:
    'Explorer, tabs, SQL editor, and table grid — a preview of the Tauri UI, not a browser database client.',
  export: 'Export',
  navbar: {
    environment: 'production',
    search: 'Search tables, queries, actions...',
  },
  sidebar: {
    title: 'Database Explorer',
    filter: 'Filter tables & columns...',
    tablesAndViews: 'Tables & Views ({count})',
    rows: { one: '{count} rows', other: '{count} rows' },
    erd: 'Interactive Visual ERD',
  },
  tabs: {
    query: 'Query 1',
    erd: 'Schema ERD',
  },
  grid: {
    search: 'Search data in rows...',
    filters: 'Filters (0)',
    hideColumns: 'Hide Columns',
    addRow: 'Add Row',
    range: 'Showing {start}–{end} of {total}',
  },
  sql: {
    run: 'Run Query (⌘↵)',
    format: 'Format SQL',
    savedQueries: 'Saved Queries (0)',
    results: 'Results Grid (3)',
    executedIn: 'Executed in <time>{time}</time>',
  },
  erd: {
    title: 'Interactive Entity Relationship Diagram (ERD)',
    summary: '{tables} • {relationships}',
    tables: { one: '{count} Tables', other: '{count} Tables' },
    relationships: { one: '{count} Relationships', other: '{count} Relationships' },
    find: 'Find table or column...',
    rows: '{count} r',
    viewData: 'View Data',
    editSchema: 'Edit Schema',
  },
} as const;
