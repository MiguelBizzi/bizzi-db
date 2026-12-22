export const databases = {
  kicker: 'Supported databases',
  title: 'One workspace, every engine you run',
  intro:
    'PostgreSQL, MySQL, SQL Server, and Supabase share one workspace: the grid, SQL editor, ERD, and schema designer work the same on all four. MongoDB, a document database, opens collections in the same grid, with no ERD or schema designer.',
  allEngines: 'All engines',
  sqlEngines: 'SQL databases',
  postgres: {
    body: 'A native tokio-postgres adapter. Browse schemas, edit rows, and run SQL against local or remote servers.',
    highlight1: 'Schemas, tables, views, and routines',
    highlight2: 'Schema-aware SQL autocomplete',
    highlight3: 'Interactive ERD from the live catalog',
  },
  mysql: {
    body: 'A native mysql_async adapter with the same workspace. Point it at a MySQL server and the grid, editor, and designer follow.',
    highlight1: 'Databases, tables, views, and routines',
    highlight2: 'MySQL dialect for generated DDL',
    highlight3: 'Interactive ERD from foreign keys',
  },
  sqlserver: {
    body: 'A native TDS session for SQL Server 2017 and newer. One database per connection; schemas, tables, views, and routines use the same grid, editor, and designer.',
    highlight1: 'SQL login with the same TLS and SSH options',
    highlight2: 'T-SQL DDL and GO batches in pending changes',
    highlight3: 'Paste sqlserver:// or mssql:// to fill the form',
  },
  supabase: {
    body: 'Its own database type, built on the PostgreSQL adapter. The sidebar shows your own schemas by default and labels the platform’s. Edge Functions, API keys, and file uploads stay in the Supabase dashboard.',
    highlight1: 'Paste a session pooler or direct connection string',
    highlight2: 'Row level security and policies, reviewed before they apply',
    highlight3: 'Project Overview for Auth, Storage, Realtime, and security',
  },
  mongodb: {
    body: 'A native adapter on the official MongoDB Rust driver. Browse collections in the grid or as JSON, and run shell commands in a query tab. There is no ERD or schema designer for documents.',
    highlight1: 'Paste a mongodb:// or mongodb+srv:// string, including Atlas',
    highlight2: 'Document edits and deletes wait in Pending Changes',
    highlight3: 'Indexes, validation rules, and JSON, NDJSON, or CSV export',
  },
  capabilities: {
    tableGrid: 'Table grid with pending commits',
    sqlEditor: 'SQL editor with export',
    export: 'Data export',
    sslModes: 'SSL modes',
  },
} as const;
