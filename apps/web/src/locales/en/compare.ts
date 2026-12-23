export const compare = {
  kicker: 'How it compares',
  title: 'Is Bizzi DB right for you?',
  good: {
    title: 'A good fit if you',
    oneApp: 'Work across PostgreSQL, MySQL, SQL Server, MongoDB, or Supabase and want one app for all of them.',
    review: 'Want to review the SQL behind an edit before it reaches the database.',
    small: 'Prefer a small keyboard-driven app with no account and no paid tier.',
  },
  notYet: {
    title: 'Look elsewhere if you',
    engine: 'Need an engine that is not on that list.',
    entra: 'Sign in to SQL Server with Windows or Microsoft Entra accounts. Bizzi DB supports SQL logins only.',
    team: 'Need shared team workspaces or cloud sync. Everything stays on your machine.',
    arm: 'Run Linux on ARM. The Linux builds are x86_64 only.',
  },
  caption: 'Bizzi DB and four other database clients',
  columns: {
    client: 'Client',
    price: 'Price',
    license: 'License',
    runtime: 'Built with',
    engines: 'Supported here',
  },
  price: {
    free: 'Free',
    dbeaver: 'Free; paid PRO edition',
    tableplus: 'Free with limits; paid license',
    beekeeper: 'Free; paid editions',
  },
  paidLicense: 'Paid license',
  runtime: {
    bizzi: 'Rust, system WebView',
    tableplus: 'Native',
    pgadmin: 'Python and React, desktop or server',
  },
  engines: {
    dbeaver: 'PostgreSQL, MySQL, SQL Server. MongoDB in PRO',
    beekeeper: 'PostgreSQL, MySQL, SQL Server. MongoDB in paid editions',
  },
  note:
    'Only the engines Bizzi DB supports are listed; some of these clients support many more. Supabase runs on PostgreSQL, so any PostgreSQL client can connect to it. Checked on <time>{date}</time> against each project\'s website.',
} as const;
