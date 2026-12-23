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
  setNativeTheme: (theme: Mode | null) => void;
  nextFrame?: (callback: () => void) => void;
}

const SWITCHING = 'data-theme-switching';

export function createAppearance({
  root,
  storage,
  systemDark,
  setNativeTheme,
  nextFrame = (callback) => requestAnimationFrame(callback),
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
  const listeners = new Set<() => void>();

  const getMode = (): Mode => preview ?? resolveMode(preferences.mode, systemDark.matches);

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

    setNativeTheme(preview ?? (preferences.mode === 'system' ? null : preferences.mode));
    write(APPEARANCE_BOOT_KEY, {
      mode: preferences.mode,
      light: resolveAppearance(preferences, 'light').vars,
      dark: resolveAppearance(preferences, 'dark').vars,
    });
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
    update(change: (current: AppearancePreferences) => AppearancePreferences): void {
      preferences = change(preferences);
      write(APPEARANCE_KEY, preferences);
      apply();
    },
    setPreviewMode(mode: Mode | null): void {
      preview = mode;
      apply();
    },
    start(): void {
      systemDark.addEventListener('change', () => {
        if (preview === null && preferences.mode === 'system') apply();
      });
      apply();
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

function setWindowTheme(theme: Mode | null): void {
  try {
    void getCurrentWindow()
      .setTheme(theme)
      .catch(() => {
        // The window keeps its current theme; the page is already themed.
      });
  } catch {
    // getCurrentWindow() throws in the browser preview.
  }
}

let instance: ReturnType<typeof createAppearance> | undefined;

// Built on first use: tests import this module without a document.
function appearance() {
  return (instance ??= createAppearance({
    root: document.documentElement,
    storage: browserStorage(),
    systemDark: window.matchMedia('(prefers-color-scheme: dark)'),
    setNativeTheme: setWindowTheme,
  }));
}

export function getAppearance(): AppearancePreferences {
  return appearance().get();
}

export function updateAppearance(change: (current: AppearancePreferences) => AppearancePreferences): void {
  appearance().update(change);
}

export function setPreviewMode(mode: Mode | null): void {
  appearance().setPreviewMode(mode);
}

export function startAppearance(): void {
  appearance().start();
}

function subscribe(listener: () => void): () => void {
  return appearance().subscribe(listener);
}

function getMode(): Mode {
  return appearance().getMode();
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
