import { sharedPoolerProject } from '@db/database';
import type { ConnectionProfile, DatabaseSchema } from '../types';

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

/** Tells two addresses of one connection apart in a message. */
export function targetLabel(profile: ConnectionProfile): string {
  const address = [`${profile.host}:${profile.port}`, profile.database].filter(Boolean).join('/');
  const place = sharedPoolerProject(profile.host, profile.user) || address;
  return profile.sshEnabled ? `${profile.sshHost} > ${place}` : place;
}

/** A saved edit that points an open connection elsewhere only takes effect on the next connect. */
export function pointsElsewhere(opened: ConnectionProfile | undefined, saved: ConnectionProfile): boolean {
  return opened !== undefined && connectionTarget(opened) !== connectionTarget(saved);
}

/**
 * The profile that describes the database an open connection reaches. A saved change of name or
 * environment counts at once, a new address only from the next connect.
 */
export function reachedProfile(
  opened: ConnectionProfile | undefined,
  saved: ConnectionProfile | undefined,
): ConnectionProfile | undefined {
  return saved && !pointsElsewhere(opened, saved) ? saved : opened;
}

/** The backend labels a schema from the saved profile, which may already point elsewhere. */
export function withOpenedAddress(
  schema: DatabaseSchema,
  opened: ConnectionProfile | undefined,
  saved: ConnectionProfile | undefined,
): DatabaseSchema {
  if (!opened || !saved || !pointsElsewhere(opened, saved)) return schema;
  return {
    ...schema,
    connectionHost: opened.host,
    connectionPort: opened.port,
    environment: opened.environment,
  };
}

/**
 * A move of the open connection takes its schema off screen, which unmounts its tabs. They hand
 * over their latest text as they go, and a failed load has no schema to show in their place.
 */
export function unloadedByMove({ moved, openId, id }: { moved: boolean; openId: string | null; id: string }): boolean {
  return moved && openId === id;
}
