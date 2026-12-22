import type { ConnectionProfile } from '../types';
import { connectionTarget } from './connectionTarget';

interface OpenSession {
  /** As the last successful connect used it; a saved edit reaches it on the next one. */
  profile?: ConnectionProfile;
  connected: boolean;
  /** Raised whenever the connection is about to be closed or reconnected. */
  ends: number;
  /** Raised when it reaches another database. */
  moves: number;
}

export interface ConnectAttempt {
  isLatest(): boolean;
  /** A newer attempt is for the same connection, so its session must not be closed. */
  isReplacedBySame(): boolean;
}

/** The session some work was started on. */
export interface SessionHold {
  connectionId: string;
  /** Read at the start, as the connection may point elsewhere once the work ends. */
  profile: ConnectionProfile | undefined;
  /** Only while nothing has closed or reconnected the connection, not even to the same database. */
  canSend(): boolean;
  /** Connected to the database it was on, though maybe through a newer session. */
  isCurrent(): boolean;
  moved(): boolean;
}

/** Editing a profile keeps its id, so the id alone does not say which database a session reaches. */
export function createConnectionSessions() {
  const sessions = new Map<string, OpenSession>();
  let latest = { number: 0, id: null as string | null };

  const session = (id: string): OpenSession => {
    const known = sessions.get(id) ?? { connected: false, ends: 0, moves: 0 };
    sessions.set(id, known);
    return known;
  };

  return {
    /**
     * Call before asking the backend to disconnect or connect: it swaps the session before its
     * answer gets here, and a script sent in between would run on the new one. `id` is null when
     * nothing opens in place of `leaving`.
     */
    begin(id: string | null, leaving: string | null): ConnectAttempt {
      latest = { number: latest.number + 1, id };
      const { number } = latest;
      for (const ending of new Set([id, leaving])) {
        if (ending === null) continue;
        const ended = session(ending);
        ended.connected = false;
        ended.ends += 1;
      }
      return {
        isLatest: () => latest.number === number,
        isReplacedBySame: () => latest.number !== number && latest.id === id,
      };
    },

    /** Returns whether the connection now reaches another database than before. */
    connected(profile: ConnectionProfile): boolean {
      const open = session(profile.id);
      const moved =
        open.profile !== undefined && connectionTarget(open.profile) !== connectionTarget(profile);
      if (moved) open.moves += 1;
      open.profile = profile;
      open.connected = true;
      return moved;
    },

    profile: (id: string | undefined) => (id === undefined ? undefined : sessions.get(id)?.profile),

    hold(connectionId: string): SessionHold {
      const open = session(connectionId);
      const { connected, ends, moves, profile } = open;
      const moved = () => open.moves !== moves;
      return {
        connectionId,
        profile,
        canSend: () => connected && open.ends === ends,
        isCurrent: () => open.connected && !moved(),
        moved,
      };
    },
  };
}
