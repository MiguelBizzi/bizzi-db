import { useSyncExternalStore } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import {
  findTheme,
  parseAppearance,
  resolveAppearance,
  resolveMode,
  type AppearancePreferences,
} from './preferences';
import type { Mode, Theme } from './theme';

export const APPEARANCE_KEY = 'bizzi.appearance';
export const APPEARANCE_BOOT_KEY = 'bizzi.appearance.boot';

interface AppearanceRoot {
  classList: { toggle(name: string, on: boolean): unknown };
  style: { setProperty(name: string, value: string): void; removeProperty(name: string): unknown };
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
}

interface AppearanceEnvironment {
  root: AppearanceRoot;
  storage: Pick<Storage, 'getItem' | 'setItem'> | undefined;
  systemDark: { readonly matches: boolean; addEventListener(type: 'change', listener: () => void): void };
  // null hands the window back to the system theme.
  setNativeTheme: (theme: Mode | null) => unknown;
  nextFrame?: (callback: () => void) => void;
  page?: { addEventListener(type: 'pagehide', listener: () => void): void };
  // Returns what cancels it.
  delay?: (callback: () => void, ms: number) => () => void;
}

interface UpdateOptions {
  /** For a run of changes, such as dragging in a color picker: only the storage write waits. */
  saveLater?: boolean;
}

const SAVE_DELAY_MS = 150;

const SWITCHING = 'data-theme-switching';

export function createAppearance({
  root,
  storage,
  systemDark,
  setNativeTheme,
  nextFrame = (callback) => requestAnimationFrame(callback),
  page,
  delay = (callback, ms) => {
    const timer = setTimeout(callback, ms);
    return () => clearTimeout(timer);
  },
}: AppearanceEnvironment) {
  const read = (key: string): string | null => {
    try {
      return storage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  };
  const write = (key: string, value: unknown) => {
    try {
      storage?.setItem(key, JSON.stringify(value));
    } catch {
      // Storage can be unavailable; the change still applies for this session.
    }
  };

  // The boot script has already set these, so the first apply must be able to remove them.
  const bootVarNames = (): string[] => {
    try {
      const boot = JSON.parse(read(APPEARANCE_BOOT_KEY) ?? 'null');
      return [...Object.keys(boot?.light ?? {}), ...Object.keys(boot?.dark ?? {})];
    } catch {
      return [];
    }
  };

  let preferences = parseAppearance(read(APPEARANCE_KEY));
  let preview: Mode | null = null;
  let written = bootVarNames();
  let applied = 0;
  // A new window already follows the system. Sending null at the start would turn a dark GTK desktop light.
  let nativeTheme: Mode | null = null;
  let nativeThemeSettled: Promise<unknown> = Promise.resolve();
  let cancelSave: (() => void) | null = null;
  const listeners = new Set<() => void>();

  const getMode = (): Mode => preview ?? resolveMode(preferences.mode, systemDark.matches);

  function writeBoot(): void {
    write(APPEARANCE_BOOT_KEY, {
      mode: preferences.mode,
      light: resolveAppearance(preferences, 'light').vars,
      dark: resolveAppearance(preferences, 'dark').vars,
    });
  }

  function save(): void {
    cancelSave?.();
    cancelSave = null;
    write(APPEARANCE_KEY, preferences);
    writeBoot();
  }

  function saveLater(): void {
    cancelSave?.();
    cancelSave = delay(save, SAVE_DELAY_MS);
  }

  function flush(): void {
    if (cancelSave) save();
  }

  function apply(): void {
    const mode = getMode();
    const { vars } = resolveAppearance(preferences, mode);
    const generation = ++applied;

    root.setAttribute(SWITCHING, '');
    root.classList.toggle('dark', mode === 'dark');
    for (const name of written) if (!(name in vars)) root.style.removeProperty(name);
    for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);
    written = Object.keys(vars);
    nextFrame(() =>
      nextFrame(() => {
        if (generation === applied) root.removeAttribute(SWITCHING);
      })
    );

    const native = preview ?? (preferences.mode === 'system' ? null : preferences.mode);
    if (native !== nativeTheme) {
      nativeThemeSettled = Promise.resolve(setNativeTheme(native)).catch(() => {
        // The window keeps its theme, or there is none in the browser preview. The page is themed.
      });
    }
    nativeTheme = native;
    listeners.forEach((listener) => listener());
  }

  return {
    get: () => preferences,
    getMode,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    update(change: (current: AppearancePreferences) => AppearancePreferences, options: UpdateOptions = {}): void {
      const next = change(preferences);
      if (next === preferences) return;
      preferences = next;
      apply();
      if (options.saveLater) saveLater();
      else save();
    },
    flush,
    setPreviewMode(mode: Mode | null): void {
      if (mode === preview) return;
      preview = mode;
      apply();
    },
    /** Switches to the opposite of what shows, which ends a preview and leaves Match system. */
    toggleMode(): void {
      const mode = getMode() === 'dark' ? 'light' : 'dark';
      preview = null;
      preferences = { ...preferences, mode };
      apply();
      save();
    },
    /** Resolves once the window has been told its theme, or could not be. */
    start(): Promise<unknown> {
      systemDark.addEventListener('change', () => {
        if (preview === null && preferences.mode === 'system') apply();
      });
      page?.addEventListener('pagehide', flush);
      apply();
      writeBoot();
      return nativeThemeSettled;
    },
  };
}

function browserStorage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

// Async, as getCurrentWindow() throws in the browser preview.
async function setWindowTheme(theme: Mode | null): Promise<void> {
  await getCurrentWindow().setTheme(theme);
}

let instance: ReturnType<typeof createAppearance> | undefined;

// Built on first use: tests import this module without a document.
function appearance() {
  return (instance ??= createAppearance({
    root: document.documentElement,
    storage: browserStorage(),
    systemDark: window.matchMedia('(prefers-color-scheme: dark)'),
    setNativeTheme: setWindowTheme,
    page: window,
  }));
}

export function getAppearance(): AppearancePreferences {
  return appearance().get();
}

export function updateAppearance(
  change: (current: AppearancePreferences) => AppearancePreferences,
  options?: UpdateOptions
): void {
  appearance().update(change, options);
}

/** Writes a change made with `saveLater` that is still waiting. */
export function flushAppearance(): void {
  appearance().flush();
}

export function setPreviewMode(mode: Mode | null): void {
  appearance().setPreviewMode(mode);
}

export function toggleMode(): void {
  appearance().toggleMode();
}

export function startAppearance(): Promise<unknown> {
  return appearance().start();
}

function subscribe(listener: () => void): () => void {
  return appearance().subscribe(listener);
}

function getMode(): Mode {
  return appearance().getMode();
}

/**
 * One value from the preferences. The component renders only when that value changes, not on every
 * step of a color being dragged, so `select` must return a primitive.
 */
export function useAppearanceValue<T extends string | number | null>(select: (preferences: AppearancePreferences) => T): T {
  return useSyncExternalStore(subscribe, () => select(getAppearance()));
}

export function useAppearance(): {
  preferences: AppearancePreferences;
  theme: Theme;
  mode: Mode;
  update: typeof updateAppearance;
} {
  const preferences = useSyncExternalStore(subscribe, getAppearance);
  const mode = useSyncExternalStore(subscribe, getMode);
  return { preferences, theme: findTheme(preferences), mode, update: updateAppearance };
}
