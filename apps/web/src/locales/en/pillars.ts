export const pillars = {
  kicker: 'Core design',
  title: 'Built as a native database tool',
  intro: 'Rust for the session. Tauri for the window. The UI stays out of the way of your data.',
  native: {
    title: 'Native through Tauri, not Electron',
    body: 'Bizzi DB is a Tauri 2 desktop app. The window is a system WebView. Connection pools, SQL execution, and SSH tunnels run in Rust — not a bundled Chromium process.',
    footnote: 'Rust core · Tauri 2 shell',
  },
  local: {
    title: 'Local-first, any database',
    body: 'Passwords stay on your machine, in the OS keychain when you enable it. Query text never leaves the app. There is no cloud account and no telemetry.',
    footnote: 'Keychain · no remote sync',
  },
  keyboard: {
    title: 'Keyboard-first workspace',
    body: 'Jump tables and queries with the command palette, run SQL with Mod-Enter, and keep edits staged until you review the generated statements.',
    footnote: '⌘K / Ctrl+K · Mod-Enter to run',
  },
} as const;
