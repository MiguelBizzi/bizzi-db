import type { WorkspaceState } from '../types';

type Loaders = Record<string, () => Promise<unknown>>;

export interface StartupLoad<L extends Loaders> {
  values: { [K in keyof L]?: Awaited<ReturnType<L[K]>> };
  errors: { [K in keyof L]?: unknown };
}

/** Runs every loader, so one that fails does not discard what the others read. */
export async function loadStartup<L extends Loaders>(loaders: L): Promise<StartupLoad<L>> {
  const values: StartupLoad<L>['values'] = {};
  const errors: StartupLoad<L>['errors'] = {};
  await Promise.all(
    (Object.keys(loaders) as (keyof L)[]).map(async (key) => {
      try {
        values[key] = (await loaders[key]()) as Awaited<ReturnType<L[typeof key]>>;
      } catch (error: unknown) {
        errors[key] = error;
      }
    })
  );
  return { values, errors };
}

export interface StartupLoadError {
  message: string;
  tabsNotSaved: boolean;
}

export interface WorkspaceGuard {
  readonly loaded: boolean;
  save: (next: WorkspaceState) => Promise<void>;
  /**
   * Takes over a workspace read from disk and returns the one to use, or null
   * when it must be ignored. `session` holds the tabs opened since a failed load.
   */
  adopt: (stored: WorkspaceState, session: WorkspaceState | null) => WorkspaceState | null;
}

/**
 * A save replaces the whole stored workspace, so nothing is written until that
 * workspace has been read: before then, the state in memory does not contain it.
 */
export function createWorkspaceGuard(
  write: (next: WorkspaceState) => Promise<void>
): WorkspaceGuard {
  let loaded = false;
  const save = async (next: WorkspaceState) => {
    if (loaded) await write(next);
  };
  return {
    get loaded() {
      return loaded;
    },
    save,
    adopt(stored, session) {
      // The open connection was not given its stored tabs, and saving replaces
      // a connection's tabs with the open ones, so adopting now would lose them.
      if (loaded || session?.currentConnectionId) return null;
      loaded = true;
      if (!session?.tabs.length) return stored;
      const merged: WorkspaceState = {
        ...stored,
        tabs: [...stored.tabs, ...session.tabs],
        activeTabByConnection: {
          ...stored.activeTabByConnection,
          ...session.activeTabByConnection,
        },
      };
      void save(merged).catch(() => undefined);
      return merged;
    },
  };
}
