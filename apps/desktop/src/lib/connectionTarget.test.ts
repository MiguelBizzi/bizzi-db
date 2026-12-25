import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import type { ConnectionProfile, DatabaseSchema } from '../types';
import {
  connectionTarget,
  pointsElsewhere,
  reachedProfile,
  targetLabel,
  unloadedByMove,
  withOpenedAddress,
} from './connectionTarget';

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

describe('a saved edit of an open connection', () => {
  const production = { ...staging, host: 'production.local', port: 5433, environment: 'production' } as ConnectionProfile;
  const loaded = { id: 'c1', connectionHost: 'production.local', connectionPort: 5433, environment: 'production' } as DatabaseSchema;

  test('points elsewhere only when it changes the database reached', () => {
    expect(pointsElsewhere(staging, production)).toBe(true);
    expect(pointsElsewhere(staging, { ...staging, name: 'Renamed', poolSize: 2 })).toBe(false);
    expect(pointsElsewhere(undefined, production)).toBe(false);
  });

  test('leaves the loaded schema with the address its data came from', () => {
    expect(withOpenedAddress(loaded, staging, production)).toMatchObject({
      connectionHost: 'staging.local',
      connectionPort: 5432,
      environment: 'staging',
    });
  });

  test('that reaches the same database shows its new environment', () => {
    const relabelled = { ...staging, environment: 'production' } as ConnectionProfile;
    const schema = { ...loaded, connectionHost: 'staging.local' };
    expect(withOpenedAddress(schema, staging, relabelled)).toBe(schema);
    expect(withOpenedAddress(schema, undefined, relabelled)).toBe(schema);
  });
});

describe('targetLabel', () => {
  test('tells apart the addresses one connection can have', () => {
    expect(targetLabel(staging)).toBe('staging.local:5432/shop');
    expect(targetLabel({ ...staging, database: '' })).toBe('staging.local:5432');
    expect(targetLabel(tunnelled)).toBe('bastion-a > staging.local:5432/shop');
  });

  test('names the project on the shared pooler, where the host is the same for all', () => {
    const pooled = { ...staging, host: 'aws-0-eu-west-1.pooler.supabase.com', user: 'postgres.refa' };
    expect(targetLabel(pooled)).toBe('refa');
  });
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

describe('reachedProfile', () => {
  test('takes labels from the saved profile while it still names the open database', () => {
    const saved = { ...staging, name: 'Shop live', environment: 'production' } as ConnectionProfile;
    expect(reachedProfile(staging, saved)).toBe(saved);
  });

  test('keeps the opened profile when the saved one points elsewhere or is gone', () => {
    expect(reachedProfile(staging, { ...staging, host: 'production.local' })).toBe(staging);
    expect(reachedProfile(staging, undefined)).toBe(staging);
  });

  test('falls back to the saved profile when none was opened', () => {
    expect(reachedProfile(undefined, staging)).toBe(staging);
    expect(reachedProfile(undefined, undefined)).toBeUndefined();
  });

  test('names the environment wherever App asks before touching production', () => {
    const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
    // The loaded schema keeps the label it had when it was read, so a relabelled connection is missed.
    expect(app).not.toMatch(/\{[^{}]*\benvironment\b[^{}]*\} = currentDatabase\b|currentDatabase\??\.environment\b/);
    expect(app.match(/<ImportDialog\b[\s\S]*?\/>/)?.[0]).toContain('environment={environmentOf(importRequest.connectionId)}');
  });
});
