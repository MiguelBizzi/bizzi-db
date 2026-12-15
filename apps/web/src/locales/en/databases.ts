export const databases = {
  kicker: 'Supported databases',
  title: 'One workspace, every engine you run',
  intro:
    'Pick PostgreSQL, MySQL, or SQL Server when you add a connection. The grid, SQL editor, ERD, and schema designer work the same on all three.',
  allEngines: 'All engines',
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
  capabilities: {
    tableGrid: 'Table grid with pending commits',
    sqlEditor: 'SQL editor with export',
    sslModes: 'SSL modes',
  },
} as const;
