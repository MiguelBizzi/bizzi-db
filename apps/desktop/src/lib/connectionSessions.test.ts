import { describe, expect, test } from 'bun:test';
import type { ConnectionProfile } from '../types';
import { createConnectionSessions } from './connectionSessions';

const HOST = 'aws-0-eu-west-1.pooler.supabase.com';
const profile = (id: string, user = 'postgres.refa', edit: Partial<ConnectionProfile> = {}) =>
  ({
    id,
    dialect: 'Supabase',
    host: HOST,
    port: 5432,
    database: 'postgres',
    user,
    sshEnabled: false,
    ...edit,
  }) as ConnectionProfile;

function opened(id = 'c1') {
  const sessions = createConnectionSessions();
  sessions.begin(id, null);
  sessions.connected(profile(id));
  return sessions;
}

describe('connection sessions', () => {
  test('keeps the address the open session reached, not a later attempt that failed', () => {
    const sessions = opened();
    sessions.begin('c1', 'c1');
    expect(sessions.profile('c1')?.user).toBe('postgres.refa');
    sessions.connected(profile('c1', 'postgres.refb'));
    expect(sessions.profile('c1')?.user).toBe('postgres.refb');
    expect(sessions.profile('other')).toBeUndefined();
  });

  test('reports a move only when the same connection reaches another database', () => {
    const sessions = createConnectionSessions();
    expect(sessions.connected(profile('c1'))).toBe(false);
    expect(sessions.connected(profile('c1', 'app.refa'))).toBe(false);
    expect(sessions.connected(profile('c2', 'postgres.refb'))).toBe(false);
    expect(sessions.connected(profile('c1', 'postgres.refb'))).toBe(true);
  });
});

describe('an attempt', () => {
  test('is no longer the latest once another starts, whichever connection it is for', () => {
    const sessions = createConnectionSessions();
    const first = sessions.begin('c1', null);
    expect(first.isLatest()).toBe(true);
    const second = sessions.begin('c1', 'c1');
    expect(first.isLatest()).toBe(false);
    expect(first.isReplacedBySame()).toBe(true);
    sessions.begin('c2', null);
    expect(first.isReplacedBySame()).toBe(false);
    expect(second.isLatest()).toBe(false);
  });

  test('going back to the connection list replaces it', () => {
    const sessions = createConnectionSessions();
    const attempt = sessions.begin('c1', null);
    sessions.begin(null, null);
    expect(attempt.isLatest()).toBe(false);
    expect(attempt.isReplacedBySame()).toBe(false);
  });
});

describe('a hold on a session', () => {
  test('may send while nothing has happened to the connection', () => {
    const sessions = opened();
    const hold = sessions.hold('c1');
    expect([hold.canSend(), hold.isCurrent(), hold.moved()]).toEqual([true, true, false]);
    sessions.begin('c2', null);
    expect(hold.canSend()).toBe(true);
  });

  // The server side swaps the session before the answer arrives here, so waiting for the answer
  // would let a script through to the new database.
  test('stops sending as soon as a reconnect starts', () => {
    const sessions = opened();
    const hold = sessions.hold('c1');
    sessions.begin('c1', 'c1');
    expect([hold.canSend(), hold.isCurrent(), hold.moved()]).toEqual([false, false, false]);
  });

  test('stops sending when the connection is left for another', () => {
    const sessions = opened();
    const hold = sessions.hold('c1');
    sessions.begin('c2', 'c1');
    sessions.connected(profile('c2'));
    expect([hold.canSend(), hold.isCurrent(), hold.moved()]).toEqual([false, false, false]);
  });

  test('a reconnect to the same database can show results but gets nothing more', () => {
    const sessions = opened();
    const hold = sessions.hold('c1');
    sessions.begin('c1', 'c1');
    sessions.connected(profile('c1'));
    expect([hold.canSend(), hold.isCurrent(), hold.moved()]).toEqual([false, true, false]);
  });

  test('a move keeps everything of the old database away, even after moving back', () => {
    const sessions = opened();
    const hold = sessions.hold('c1');
    sessions.begin('c1', 'c1');
    sessions.connected(profile('c1', 'postgres.refb'));
    expect([hold.canSend(), hold.isCurrent(), hold.moved()]).toEqual([false, false, true]);
    sessions.begin('c1', 'c1');
    sessions.connected(profile('c1'));
    expect([hold.canSend(), hold.isCurrent(), hold.moved()]).toEqual([false, false, true]);
  });

  test('taken while a reconnect is running cannot send, then or later', () => {
    const sessions = opened();
    sessions.begin('c1', 'c1');
    const hold = sessions.hold('c1');
    expect(hold.canSend()).toBe(false);
    sessions.connected(profile('c1', 'postgres.refb'));
    expect(hold.canSend()).toBe(false);
  });
});
