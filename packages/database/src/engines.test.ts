import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  DIALECTS,
  ENGINES,
  SUPPORTED_ENGINES,
  dialectModule,
  documentEngine,
  engineMeta,
  isDocumentEngine,
} from './index';

function rustMongoParamKeys(): string[] {
  const source = readFileSync(new URL('../../../crates/core/src/engines.rs', import.meta.url), 'utf8');
  const block = /const MONGO_PARAMS: &\[ParamRule\] = &\[\n([\s\S]*?)\n\];/.exec(source.replaceAll('\r\n', '\n'));
  if (!block) throw new Error('MONGO_PARAMS not found in crates/core/src/engines.rs');
  return [...block[1].matchAll(/\bkey: "([^"]+)"/g)].map((match) => match[1]);
}

describe('engine registry', () => {
  test('MongoDB is a document engine with collection nouns', () => {
    const meta = engineMeta('MongoDB');
    expect(isDocumentEngine(meta)).toBe(true);
    expect(meta?.nouns.container).toBe('Collection');
    expect(documentEngine('MongoDB')?.id).toBe('MongoDB');
    expect(documentEngine('PostgreSQL')).toBeUndefined();
  });

  test('MongoDB is not a SQL dialect', () => {
    expect(dialectModule('MongoDB')).toBeUndefined();
  });

  test('relational engines carry the shared meta', () => {
    for (const dialect of Object.values(DIALECTS)) {
      expect(dialect.paradigm).toBe('relational');
      expect(dialect.databaseOptional).toBe(dialect.capabilities.emptyDatabaseAllowed);
      expect(dialect.connectionParams).toEqual([]);
      expect(dialect.nouns.container).toBe('Table');
      expect(dialect.supported).toBe(true);
    }
  });

  test('each dialect names its SQL family and only Supabase has platform features', () => {
    for (const id of ['PostgreSQL', 'MySQL', 'SQLServer'] as const) {
      expect(DIALECTS[id].family).toBe(id);
      expect(DIALECTS[id].capabilities).toMatchObject({
        rowSecurity: false,
        platformOverview: false,
      });
    }
  });

  test('Supabase speaks PostgreSQL with platform features on', () => {
    const { Supabase, PostgreSQL } = DIALECTS;
    expect(Supabase.family).toBe('PostgreSQL');
    expect(Supabase.label).toBe('Supabase');
    expect(Supabase.quoteIdent).toBe(PostgreSQL.quoteIdent);
    expect(Supabase.capabilities).toEqual({
      ...PostgreSQL.capabilities,
      rowSecurity: true,
      platformOverview: true,
    });
    expect(Supabase.defaultSsl).toBe(true);
    expect(Supabase.defaultPoolSize).toBe(4);
    expect(Supabase.extraConnections).toBe(3);
    expect(PostgreSQL.extraConnections).toBeUndefined();
    expect(Supabase.defaultHost).toBe('');
    expect(Supabase.hostSuffixes).toEqual(['supabase.co', 'supabase.com']);
    expect(Supabase.uriSchemes).toEqual(['postgres', 'postgresql']);
  });

  test('endpointIssue flags what the shared pooler cannot serve', () => {
    const issue = DIALECTS.Supabase.endpointIssue!;
    const pooler = 'aws-0-eu-west-1.pooler.supabase.com';
    expect(issue({ host: pooler, port: 6543, user: 'postgres.abc' })).toBe('transactionPooler');
    expect(issue({ host: pooler.toUpperCase(), port: 6543, user: 'postgres.abc' })).toBe(
      'transactionPooler',
    );
    expect(issue({ host: pooler, port: 5432, user: 'postgres' })).toBe('poolerUser');
    expect(issue({ host: pooler, port: 5432, user: 'postgres.abc' })).toBeNull();
    expect(issue({ host: 'db.abc.supabase.co', port: 6543, user: 'postgres' })).toBeNull();
    expect(issue({ host: '127.0.0.1', port: 54322, user: 'postgres' })).toBeNull();
    expect(issue({ host: 'pooler.supabase.com.evil.com', port: 6543, user: 'postgres' })).toBeNull();
  });

  test('platformProject reads the project from the address and never guesses it', () => {
    const project = DIALECTS.Supabase.platformProject!;
    const ref = 'abcdefghijklmnopqrst';
    const pooler = 'aws-0-eu-west-1.pooler.supabase.com';
    expect(project({ host: pooler, user: `postgres.${ref}` })).toEqual({ ref, region: 'eu-west-1' });
    expect(project({ host: `AWS-1-AP-SOUTHEAST-2.pooler.supabase.com`, user: `my.role.${ref}` })).toEqual({
      ref,
      region: 'ap-southeast-2',
    });
    expect(project({ host: `db.${ref}.supabase.co`, user: 'postgres' })).toEqual({ ref, region: undefined });
    for (const host of ['127.0.0.1', `db.${ref}.supabase.co.evil.com`, `db.short.supabase.co`]) {
      expect(project({ host, user: `postgres.${ref}` })).toEqual({ ref: undefined, region: undefined });
    }
    expect(project({ host: pooler, user: 'postgres.UPPER' }).ref).toBeUndefined();
  });

  test('connectionParams keys equal the Rust allowlist', () => {
    expect(ENGINES.MongoDB.connectionParams.map((p) => p.key).sort()).toEqual(rustMongoParamKeys().sort());
    expect(ENGINES.MongoDB.portHiddenBy).toBe('srv');
  });

  test('picker lists supported engines, relational first', () => {
    expect(SUPPORTED_ENGINES.map((e) => e.id)).toEqual(['PostgreSQL', 'MySQL', 'SQLServer', 'Supabase', 'MongoDB']);
    expect(Object.keys(ENGINES)).toEqual(['PostgreSQL', 'MySQL', 'SQLServer', 'Supabase', 'MongoDB']);
  });
});
