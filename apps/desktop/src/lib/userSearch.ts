import type { PlatformSection } from '@db/shared';

export interface UserSearchState {
  term: string;
  loading: boolean;
  /** The users found, which are personal data: they are kept only while the page shows them. */
  section?: PlatformSection;
  failure?: { cause: unknown };
}

/** Shows only the latest search. An empty term ends it, and repeating one keeps its users in sight. */
export function createUserSearch(
  fetchUsers: (connectionId: string, term: string) => Promise<PlatformSection>,
  emit: (state: UserSearchState | undefined) => void,
): (connectionId: string, term: string) => Promise<void> {
  let latest = 0;
  let shown: { connectionId: string; term: string; section: PlatformSection } | undefined;
  return async (connectionId, text) => {
    const search = ++latest;
    const term = text.trim();
    const kept = shown?.connectionId === connectionId && shown.term === term ? shown.section : undefined;
    shown = undefined;
    if (!term) {
      emit(undefined);
      return;
    }
    emit({ term, loading: true, ...(kept && { section: kept }) });
    try {
      const section = await fetchUsers(connectionId, term);
      if (search !== latest) return;
      shown = { connectionId, term, section };
      emit({ term, loading: false, section });
    } catch (cause) {
      if (search === latest) emit({ term, loading: false, failure: { cause } });
    }
  };
}
