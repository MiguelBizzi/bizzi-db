export const features = {
  kicker: 'What ships in v{version}',
  title: 'Browse, query, and design your database',
  intro:
    'SQL, tables, schema, and connections — for PostgreSQL, MySQL, SQL Server, and Supabase, running on your machine. MongoDB has its own document views.',
  tableGrid: {
    title: 'Table grid with pending commits',
    body: 'Browse rows with search, filters, and paging. Edit cells inline or delete rows, then review the SQL in the pending-changes drawer before it hits your database. New rows go in as soon as you confirm them.',
  },
  sqlEditor: {
    body: 'CodeMirror with PostgreSQL, MySQL, and T-SQL highlighting, schema-aware autocomplete, lint in the gutter, and sql-formatter. Results export as CSV, JSON, Markdown, or SQL.',
  },
  erd: {
    title: 'Interactive ERD',
    body: 'Foreign-key edges from the live catalog. Pan, zoom, search, drag tables, and export a PNG. Open a node straight into its data grid or schema designer.',
  },
  schemaDesigner: {
    body: 'Inspect columns and indexes, then add, edit, or drop columns by executing the generated DDL against your database.',
  },
  ssh: {
    title: 'SSH tunnels and SSL',
    body: 'Connect through a bastion with password or private-key auth. SSL modes are validated in Rust, not only in the form.',
  },
  palette: {
    title: 'Command palette',
    body: '⌘K / Ctrl+K jumps to tables, saved queries, the ERD, metrics, pending changes, and the activity log without leaving the keyboard.',
  },
} as const;
