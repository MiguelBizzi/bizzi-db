import { sharedPoolerProject } from '@db/database';
import type { ConnectionProfile } from '../types';

/**
 * Which database a profile reaches. Two profiles with the same target can share
 * staged changes and loaded rows; credentials, TLS and labels don't matter to that,
 * except where the user names the project.
 */
export function connectionTarget(profile: ConnectionProfile): string {
  const params = Object.entries(profile.params ?? {}).sort(([a], [b]) => (a < b ? -1 : 1));
  const project = sharedPoolerProject(profile.host, profile.user);
  return JSON.stringify([
    profile.dialect,
    project === null ? profile.host : profile.host.toLowerCase(),
    project,
    profile.port,
    profile.database,
    // The database host is resolved from the SSH server, so the same address can be another machine.
    profile.sshEnabled ? [profile.sshHost, profile.sshPort] : null,
    params,
  ]);
}

/**
 * A move of the open connection takes its schema off screen, which unmounts its tabs. They hand
 * over their latest text as they go, and a failed load has no schema to show in their place.
 */
export function unloadedByMove({ moved, openId, id }: { moved: boolean; openId: string | null; id: string }): boolean {
  return moved && openId === id;
}
