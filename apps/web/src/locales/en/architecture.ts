export const architecture = {
  title: 'Why Rust and Tauri',
  intro:
    'The desktop client is a thin UI over a Rust session. Tauri 2 hosts that UI in a native window instead of shipping Chromium.',
  layers: {
    window: 'Window',
    session: 'Session',
    machine: 'Machine',
  },
  session: {
    title: 'Rust owns the session',
    body: 'The PostgreSQL, MySQL, SQL Server, MongoDB, and Supabase adapters, connection validation, identifier quoting, and SSH tunnel live in Rust. The UI invokes those commands; it does not talk to your database itself.',
  },
  window: {
    title: 'Tauri 2 instead of Electron',
    body: 'The desktop shell is Tauri 2. You get a native window and the OS WebView. Updates come from GitHub Releases and are signature-checked before install.',
  },
  machine: {
    title: 'Secrets stay on the machine',
    body: 'Enable the OS keychain (macOS Keychain, Windows Credential Manager, or the Linux Secret Service keyring) or keep a local secret file. Profile metadata is SQLite in the app-data directory.',
  },
} as const;
