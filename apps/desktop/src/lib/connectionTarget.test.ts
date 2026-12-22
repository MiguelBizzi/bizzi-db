import { describe, expect, test } from 'bun:test';
import type { ConnectionProfile } from '../types';
import { connectionTarget, unloadedByMove } from './connectionTarget';

const staging: ConnectionProfile = {
  id: 'c1',
  name: 'Shop',
  dialect: 'PostgreSQL',
  host: 'staging.local',
  port: 5432,
  database: 'shop',
  user: 'app',
  sslMode: 'Require',
  poolSize: 4,
  environment: 'staging',
  status: 'connected',
  sshEnabled: false,
  sshHost: '',
  sshPort: 22,
  sshUser: '',
  sshAuth: 'agent',
} as ConnectionProfile;
const tunnelled = { ...staging, sshEnabled: true, sshHost: 'bastion-a' };

describe('connectionTarget', () => {
  const moves: [string, ConnectionProfile, Partial<ConnectionProfile>][] = [
    ['engine', staging, { dialect: 'MySQL' }],
    ['host', staging, { host: 'production.local' }],
    ['port', staging, { port: 5433 }],
    ['database', staging, { database: 'shop_live' }],
    ['SSH on', staging, { sshEnabled: true, sshHost: 'bastion-a' }],
    ['SSH host', tunnelled, { sshHost: 'bastion-b' }],
    ['SSH port', tunnelled, { sshPort: 2222 }],
    ['MongoDB seed list', staging, { params: { hosts: 'b:27017' } }],
  ];
  test.each(moves)('changes with the %s', (_, from, edit) => {
    expect(connectionTarget({ ...from, ...edit })).not.toBe(connectionTarget(from));
  });

  test('stays the same for edits that reach the same database', () => {
    const edit = {
      name: 'Renamed',
      user: 'admin',
      poolSize: 8,
      environment: 'production',
      sslMode: 'Enabled',
      folderId: 'f1',
      status: 'disconnected',
      sshHost: 'unused while SSH is off',
      params: {},
    } as Partial<ConnectionProfile>;
    expect(connectionTarget({ ...staging, ...edit })).toBe(connectionTarget(staging));
  });

  test('ignores the order params were saved in', () => {
    const a = { ...staging, params: { srv: 'true', hosts: 'b' } };
    const b = { ...staging, params: { hosts: 'b', srv: 'true' } };
    expect(connectionTarget(a)).toBe(connectionTarget(b));
  });
});

describe('connectionTarget on the Supabase shared pooler', () => {
  const host = 'aws-0-eu-west-1.pooler.supabase.com';
  const pooled = { ...staging, dialect: 'Supabase', host, database: 'postgres', user: 'postgres.refa' } as ConnectionProfile;
  const profiles = [
    ['Supabase', pooled],
    ['PostgreSQL', { ...pooled, dialect: 'PostgreSQL' } as ConnectionProfile],
  ] as const;
  const to = (from: ConnectionProfile, edit: Partial<ConnectionProfile>) =>
    connectionTarget({ ...from, ...edit });

  test.each(profiles)('changes with the project of a %s profile', (_, from) => {
    expect(to(from, { user: 'postgres.refb' })).not.toBe(connectionTarget(from));
    expect(to(from, { user: 'postgres.refb', host: host.toUpperCase() })).not.toBe(connectionTarget(from));
  });

  test.each(profiles)('stays the same for another role of a %s profile', (_, from) => {
    expect(to(from, { user: 'app.refa' })).toBe(connectionTarget(from));
    expect(to(from, { user: 'reporting.readonly.refa' })).toBe(connectionTarget(from));
  });

  test('reads the host whatever its case', () => {
    expect(to(pooled, { host: host.toUpperCase() })).toBe(connectionTarget(pooled));
  });

  test.each(['db.refa.supabase.co', 'staging.local', 'pooler.supabase.com.evil.com'])(
    'ignores the user on %s',
    (other) => {
      const from = { ...pooled, host: other };
      expect(to(from, { user: 'postgres.refb' })).toBe(connectionTarget(from));
    },
  );
});

describe('unloadedByMove', () => {
  test('is true when the open connection reaches another database', () => {
    expect(unloadedByMove({ moved: true, openId: 'c1', id: 'c1' })).toBe(true);
  });

  test('is false for a plain reconnect, or a move of a connection that is not open', () => {
    expect(unloadedByMove({ moved: false, openId: 'c1', id: 'c1' })).toBe(false);
    expect(unloadedByMove({ moved: true, openId: 'c2', id: 'c1' })).toBe(false);
    expect(unloadedByMove({ moved: true, openId: null, id: 'c1' })).toBe(false);
  });
});
