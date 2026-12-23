// Runs before the first paint so a light user never sees a dark flash. It only replays what
// lib/appearance/appearance.ts stored, and must stay a plain script without imports.
(() => {
  try {
    const boot = JSON.parse(localStorage.getItem('bizzi.appearance.boot'));
    const system = () => (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    const mode = boot.mode === 'system' ? system() : boot.mode;
    if (mode !== 'light' && mode !== 'dark') return;

    const root = document.documentElement;
    root.classList.toggle('dark', mode === 'dark');
    for (const [name, value] of Object.entries(boot[mode] ?? {})) {
      if (name.startsWith('--')) root.style.setProperty(name, value);
    }
  } catch {
    // Nothing stored yet, or unreadable: index.html's dark default stands until the app applies.
  }
})();
