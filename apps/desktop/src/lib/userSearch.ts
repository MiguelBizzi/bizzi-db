import type { PlatformSection } from '@db/shared';
import { RUST_MESSAGES } from './rustMessages';

export interface UserSearchState {
  term: string;
  loading: boolean;
  /** The users found, which are personal data: they are kept only while the page shows them. */
  section?: PlatformSection;
  failure?: { cause: unknown };
}

const tookTooLong = (cause: unknown) => RUST_MESSAGES[String(cause)] === 'errors.rust.userSearchTooSlow';

/** Shows only the latest search. */
export function createUserSearch(
  fetchUsers: (connectionId: string, term: string) => Promise<PlatformSection>,
  emit: (state: UserSearchState | undefined) => void,
) {
  let latest = 0;
  let asked: { connectionId: string; term: string; section?: PlatformSection; tooSlow?: boolean } | undefined;

  const run = async (connectionId: string, term: string, kept?: PlatformSection) => {
    const search = ++latest;
    asked = term ? { connectionId, term } : undefined;
    if (!term) {
      emit(undefined);
      return;
    }
    emit({ term, loading: true, ...(kept && { section: kept }) });
    try {
      const section = await fetchUsers(connectionId, term);
      if (search !== latest) return;
      asked = { connectionId, term, section };
      emit({ term, loading: false, section });
    } catch (cause) {
      if (search !== latest) return;
      asked = { connectionId, term, tooSlow: tookTooLong(cause) };
      emit({ term, loading: false, failure: { cause } });
    }
  };

  return {
    /** An empty term ends the search. */
    search: (connectionId: string, text: string) => run(connectionId, text.trim()),
    /**
     * Repeats the search, as the users may have changed, with the ones it found still in sight. One
     * that took too long would again, so it is left to the user. Another connection ends it.
     */
    refresh: async (connectionId: string) => {
      if (asked?.connectionId !== connectionId) return run(connectionId, '');
      if (!asked.tooSlow) return run(connectionId, asked.term, asked.section);
    },
  };
}
