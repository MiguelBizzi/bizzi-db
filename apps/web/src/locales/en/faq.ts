export const faq = {
  title: 'Frequently asked questions',
  databases: {
    q: 'Which databases does Bizzi DB support?',
    a: 'PostgreSQL, MySQL, SQL Server (2017 or newer, SQL login), MongoDB, and Supabase. Each runs on a native Rust adapter, and Supabase builds on the PostgreSQL one. The SQL databases share the grid, SQL editor, ERD, and schema designer; MongoDB opens collections in the same grid and takes shell commands in its query tab. Pick the engine when you add a connection.',
  },
  passwords: {
    q: 'Where are connection passwords stored?',
    a: 'On your machine. Turn on the OS keychain in Settings, or keep secrets in a local file under the app-data directory. Nothing is uploaded.',
  },
  offline: {
    q: 'Does it work offline?',
    a: 'Yes. The desktop app does not need the internet to connect to local or private PostgreSQL, MySQL, SQL Server, and MongoDB servers, or to a local Supabase stack. The app checks GitHub Releases for updates on launch and every six hours, and stays quiet when there is no connection.',
  },
  ssh: {
    q: 'Can I connect through SSH?',
    a: 'Yes. A connection can open an SSH tunnel with a password or a private key. A tunnel reaches a single host, so it does not work with mongodb+srv addresses or MongoDB connections that list several hosts. SSL modes are configured per profile.',
  },
  install: {
    q: 'How do I install it?',
    a: 'Download the universal macOS DMG, the Windows x64 installer, or the Linux x86_64 .deb or AppImage from the latest GitHub Release. On Windows the installer is not code-signed yet, so the first time SmartScreen says "Windows protected your PC": choose More info, then Run anyway. Updates after that install from inside the app and are verified before they run.',
  },
  why: {
    q: 'Why Rust and Tauri?',
    a: 'Rust runs the database session, SSH, and validation so connection handling stays outside the UI thread. Tauri 2 wraps that in a native window with a system WebView instead of shipping Chromium.',
  },
  openSource: {
    q: 'Is Bizzi DB free and open source?',
    a: 'Yes. It is released under the MIT license and the source is on GitHub. Every feature is in the free download. There is no paid edition, account, or trial.',
  },
  production: {
    q: 'Is it safe to use on a production database?',
    a: 'Cell edits, row deletions, column changes, and drops wait in Pending Changes, where you review them before you apply. New rows and new objects, such as an index, are created as soon as you confirm them. Statements you run yourself in the SQL editor execute as written, as in any client. For extra safety, connect with a read-only database user.',
  },
  supabase: {
    q: 'Can I connect to Supabase from a desktop app?',
    a: 'Yes. Choose Supabase and paste the session pooler or direct connection string from your project. You can browse tables, run SQL, and manage row level security policies. Edge Functions, API keys, and file uploads stay in the Supabase dashboard.',
  },
  atlas: {
    q: 'Does it work with MongoDB Atlas?',
    a: 'Yes. Paste the mongodb+srv connection string from Atlas. You can browse and edit documents, run shell commands, manage indexes and validation rules, and export to JSON, NDJSON, or CSV.',
  },
} as const;
