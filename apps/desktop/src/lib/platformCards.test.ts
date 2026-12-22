import { describe, expect, test } from 'bun:test';
import { createFormatters } from '@db/i18n';
import { tEn } from '../i18n';
import type { PlatformItem, PlatformOverview, PlatformSection } from '@db/shared';
import {
  apiView,
  authView,
  countedSection,
  extensionsView,
  formatDuration,
  jobsView,
  missingSections,
  pageFailure,
  limitText,
  parseTimeout,
  performanceView,
  projectView,
  securityFindings,
  expectsSection,
  sectionIsCurrent,
  storageForNewBucket,
} from './platformCards';
import type { GroupState } from './platformOverview';

const section = (id: string, metrics: Record<string, number> = {}, items: PlatformItem[] = []): PlatformSection => ({
  id,
  metrics: Object.entries(metrics).map(([key, value]) => ({ key, value })),
  items,
});
const item = (kind: string, name: string, details: Record<string, string> = {}, schema?: string): PlatformItem => ({
  kind,
  name,
  schema,
  details,
});
const loaded = (...sections: PlatformSection[]): GroupState => ({ overview: { sections }, loading: false });
const waiting: GroupState = { loading: true };
const failed = (cause: string, overview?: PlatformOverview): GroupState => ({
  ...(overview && { overview }),
  failure: { cause },
  loading: false,
});

describe('pageFailure', () => {
  test('two groups that fail give one notice, about the essentials', () => {
    expect(pageFailure({ essentials: failed('gone'), details: failed('gone too') })).toEqual({
      cause: 'gone',
      left: 'nothing',
    });
  });

  test('says whether what is on screen is old, partly old or missing a part', () => {
    const overview = { sections: [] };
    expect(pageFailure({ essentials: failed('x', overview), details: failed('x', overview) })?.left).toBe('old');
    expect(pageFailure({ essentials: failed('x', overview), details: failed('x') })?.left).toBe('some');
    expect(pageFailure({ essentials: loaded(), details: failed('x') })).toEqual({ cause: 'x', left: 'some' });
    expect(pageFailure({ essentials: loaded(), details: waiting })).toBeUndefined();
  });

  test('a rejection with no value is still a failure', () => {
    const none: GroupState = { failure: { cause: undefined }, loading: false };
    expect(pageFailure({ essentials: none, details: waiting })).toEqual({ cause: undefined, left: 'some' });
  });
});

describe('missingSections', () => {
  const cards = [
    { id: 'project', group: 'essentials' },
    { id: 'performance', group: 'details' },
    { id: 'jobs', group: 'details' },
    { id: 'vault', group: 'details' },
  ] as const;
  const essentials = loaded(section('extensions', {}, [item('extension', 'pg_cron')]));

  test('names what a failed group would have shown, as far as the project has it', () => {
    expect(missingSections(cards, { essentials, details: failed('gone') })).toEqual(['performance', 'jobs']);
  });

  test('nothing is missing while the last answer is kept or awaited', () => {
    expect(missingSections(cards, { essentials, details: failed('gone', { sections: [] }) })).toEqual([]);
    expect(missingSections(cards, { essentials, details: waiting })).toEqual([]);
  });
});

describe('countedSection', () => {
  const small = section('auth', { users: 3, beyondScan: 0 });
  const large = section('auth', { beyondScan: 1, usersEstimate: 90_000 });

  test('a small table is counted by the essentials', () => {
    const details = loaded(section('auth', { beyondScan: 0 }));
    expect(countedSection('auth', { essentials: loaded(small), details })).toEqual({ section: small, state: 'counted' });
  });

  test('a larger one is counted by the details, and waits for them', () => {
    const essentials = loaded(large);
    expect(countedSection('auth', { essentials, details: waiting })).toEqual({ section: large, state: 'counting' });
    const counted = section('auth', { users: 91_234, beyondScan: 0 });
    expect(countedSection('auth', { essentials, details: loaded(counted) })).toEqual({
      section: counted,
      state: 'counted',
    });
  });

  test('one that is too large, or whose count failed, has no figure', () => {
    const essentials = loaded(large);
    expect(countedSection('auth', { essentials, details: loaded(large) })).toEqual({ section: large, state: 'tooLarge' });
    expect(countedSection('auth', { essentials, details: failed('gone') })).toEqual({
      section: large,
      state: 'uncounted',
    });
    const error = { ...section('auth'), error: 'canceling statement due to statement timeout' };
    expect(countedSection('auth', { essentials, details: loaded(error) })).toEqual({
      section: large,
      state: 'uncounted',
      error: error.error,
    });
  });

  test('an unread section stays as it is', () => {
    const denied = { ...section('auth'), error: 'permission denied for schema auth' };
    expect(countedSection('auth', { essentials: loaded(denied), details: waiting })).toEqual({
      section: denied,
      state: 'counted',
    });
    expect(countedSection('auth', { essentials: waiting, details: waiting })).toEqual({
      section: undefined,
      state: 'counted',
    });
  });
});

describe('expectsSection', () => {
  const extensions = (...names: string[]) =>
    loaded(section('extensions', {}, names.map((name) => item('extension', name, {}, 'x'))));

  test('waits only for the optional parts the project has', () => {
    expect(expectsSection('jobs', extensions('pg_cron'))).toBe(true);
    expect(expectsSection('jobs', extensions('supabase_vault'))).toBe(false);
    expect(expectsSection('vault', extensions('supabase_vault'))).toBe(true);
    expect(expectsSection('vault', waiting)).toBe(false);
    expect(expectsSection('performance', waiting)).toBe(true);
  });
});

describe('sectionIsCurrent', () => {
  const counted = (beyondScan: number) => ({ sections: [section('auth', { beyondScan })] });
  const current = (essentials: GroupState, details: GroupState) => sectionIsCurrent('auth', { essentials, details });

  test('a counted section follows the group its figures came from', () => {
    const quick = { overview: counted(0), loading: false };
    const large = { overview: counted(1), loading: false };
    const old = { overview: counted(0), failure: { cause: 1 }, loading: false };
    expect(current(quick, { loading: true })).toBe(true);
    expect(current({ ...quick, loading: true }, quick)).toBe(false);
    expect(current(large, quick)).toBe(true);
    expect(current(large, old)).toBe(false);
    expect(current(large, { loading: true })).toBe(true);
  });
});

describe('storageForNewBucket', () => {
  test('waits for a current answer, and gives up without storage', () => {
    const storage = loaded(section('storage'));
    expect(storageForNewBucket({ essentials: waiting, details: waiting })).toBe('waiting');
    expect(storageForNewBucket({ essentials: { ...storage, loading: true }, details: waiting })).toBe('waiting');
    expect(storageForNewBucket({ essentials: storage, details: waiting })).toBe('ready');
    expect(storageForNewBucket({ essentials: loaded(), details: waiting })).toBe('missing');
    expect(storageForNewBucket({ essentials: failed('x', storage.overview), details: waiting })).toBe('missing');
    const refused = loaded({ ...section('storage'), error: 'no' });
    expect(storageForNewBucket({ essentials: refused, details: waiting })).toBe('missing');
  });
});

describe('projectView', () => {
  test('reads the server and the latest migration', () => {
    const view = projectView(
      section(
        'project',
        {
          databaseBytes: 1024,
          connections: 48,
          maxConnections: 60,
          blocksHit: 990,
          blocksRead: 10,
          statsResetAt: 1_767_225_600,
          startedAt: 1_767_225_600,
        },
        [item('server', '17.4 (Ubuntu 17.4-1)'), item('migration', '20260102093000', { title: 'create_todos' })],
      ),
    );
    expect(view).toEqual({
      version: '17.4',
      bytes: 1024,
      connections: 48,
      maxConnections: 60,
      nearConnectionLimit: true,
      cacheHitRatio: 0.99,
      cacheHitLow: false,
      statsResetAt: new Date('2026-01-01T00:00:00Z'),
      startedAt: new Date('2026-01-01T00:00:00Z'),
      migration: { version: '20260102093000', title: 'create_todos', at: new Date('2026-01-02T09:30:00Z') },
    });
  });

  test('leaves out what the server does not tell', () => {
    const view = projectView(
      section('project', { maxConnections: 60, blocksHit: 0, blocksRead: 0 }, [item('migration', '0001_init')]),
    );
    expect(view.cacheHitRatio).toBeUndefined();
    expect(view.connections).toBeUndefined();
    expect(view.nearConnectionLimit).toBe(false);
    expect(view.statsResetAt).toBeUndefined();
    expect(view.migration).toEqual({ version: '0001_init', title: undefined, at: undefined });
  });

  test('a low cache hit ratio is marked once there are enough reads to judge', () => {
    const low = (blocksHit: number, blocksRead: number) =>
      projectView(section('project', { blocksHit, blocksRead })).cacheHitLow;
    expect(low(900_000, 100_000)).toBe(true);
    expect(low(990_000, 10_000)).toBe(false);
    expect(low(900, 100)).toBe(false);
  });

  test('the cache hit ratio is rounded down to what the page shows, and judged as shown', () => {
    const view = (blocksHit: number) =>
      projectView(section('project', { blocksHit, blocksRead: 1_000_000 - blocksHit }));
    expect(view(999_999).cacheHitRatio).toBe(0.999);
    expect(view(990_400)).toMatchObject({ cacheHitRatio: 0.99, cacheHitLow: false });
    expect(view(989_999)).toMatchObject({ cacheHitRatio: 0.989, cacheHitLow: true });
  });

  test('digits that are no date give no date', () => {
    const view = projectView(section('project', {}, [item('migration', '99999999999999')]));
    expect(view.migration?.at).toBeUndefined();
  });
});

describe('authView', () => {
  test('separates sign-in providers from the newest users', () => {
    const view = authView(
      section('auth', {}, [
        item('provider', 'email', { users: '12' }),
        item('user', 'a@example.com', {
          id: 'u1',
          email: 'a@example.com',
          provider: 'email',
          anonymous: 'false',
          confirmed: 'false',
          emailConfirmed: 'false',
          createdAt: '2026-01-01T00:00:00+00:00',
          bannedUntil: 'infinity',
        }),
        item('user', 'u2', { id: 'u2', anonymous: 'true', confirmed: 'false', emailConfirmed: 'false', lastSignInAt: '2026-01-02T00:00:00+00:00' }),
        item('user', '1555', { id: 'u3', phone: '1555', anonymous: 'false', confirmed: 'true', emailConfirmed: 'false' }),
      ]),
    );
    expect(view.providers).toEqual([{ name: 'email', users: 12 }]);
    expect(view.newest).toEqual([
      {
        id: 'u1',
        contact: 'a@example.com',
        provider: 'email',
        anonymous: false,
        unconfirmed: true,
        emailUnconfirmed: true,
        banned: true,
        bannedUntil: undefined,
        createdAt: new Date('2026-01-01T00:00:00Z'),
        lastSignInAt: undefined,
      },
      {
        id: 'u2',
        contact: undefined,
        provider: undefined,
        anonymous: true,
        unconfirmed: false,
        emailUnconfirmed: false,
        banned: false,
        bannedUntil: undefined,
        createdAt: undefined,
        lastSignInAt: new Date('2026-01-02T00:00:00Z'),
      },
      {
        id: 'u3',
        contact: '1555',
        provider: undefined,
        anonymous: false,
        unconfirmed: false,
        emailUnconfirmed: false,
        banned: false,
        bannedUntil: undefined,
        createdAt: undefined,
        lastSignInAt: undefined,
      },
    ]);
  });
});

describe('securityFindings', () => {
  test('ranks the findings and counts each rank', () => {
    const view = securityFindings(
      section('security', {}, [
        item('openTable', 'notes', {}, 'public'),
        item('bypassView', 'titles', {}, 'public'),
        item('materializedView', 'totals', {}, 'public'),
        item('noPolicyTable', 'users', {}, 'public'),
        item(
          'definerFunction',
          'wipe',
          { arguments: 'id bigint', inputTypes: 'pg_catalog.int8', argumentTypes: 'IN pg_catalog.int8', roles: 'anon, authenticated', fixedSearchPath: 'false', procedure: 'true' },
          'public',
        ),
        item(
          'definerFunction',
          'count',
          { arguments: '', inputTypes: '', argumentTypes: '', roles: 'authenticated', fixedSearchPath: 'true', procedure: 'false' },
          'public',
        ),
      ]),
    );
    expect(view.counts).toEqual({ error: 2, warning: 3, info: 1 });
    expect(view.functions).toEqual([
      {
        schema: 'public',
        name: 'wipe',
        arguments: 'id bigint',
        inputTypes: 'pg_catalog.int8',
        argumentTypes: 'IN pg_catalog.int8',
        signature: 'public.wipe(id bigint)',
        roles: ['anon', 'authenticated'],
        fixedSearchPath: false,
        isProcedure: true,
      },
      {
        schema: 'public',
        name: 'count',
        arguments: '',
        inputTypes: '',
        argumentTypes: '',
        signature: 'public.count()',
        roles: ['authenticated'],
        fixedSearchPath: true,
        isProcedure: false,
      },
    ]);
    expect(view.noPolicy).toEqual([{ schema: 'public', name: 'users' }]);
  });
});

describe('performanceView', () => {
  test('reads each list with what an action needs', () => {
    const view = performanceView(
      section(
        'performance',
        { statementsTracked: 1, statementsMs: 1000, statementsResetAt: 1_767_225_600, unindexedForeignKeys: 140, ownActivityOnly: 0, statementsInstalled: 1, tablesSkipped: 2 },
        [
          item('largestTable', 'events', { bytes: '4096', indexBytes: '1024', rowsEstimate: '12' }, 'public'),
          item('largestTable', 'fresh', { bytes: '0', indexBytes: '0' }, 'public'),
          item(
            'unindexedForeignKey',
            'todos',
            { constraint: 'todos_fk', columns: '["user, id", "org"]', targetSchema: 'public', target: 'users' },
            'public',
          ),
          item('unusedIndex', 'todos_due', { table: 'todos', bytes: '8192', foreignKey: 'true' }, 'public'),
          item('statement', '-12', {
            statement: 'SELECT 1',
            truncated: 'false',
            calls: '4',
            rows: '4',
            totalMs: '250.5',
            meanMs: '62.63',
          }),
          item('statement', '13', { truncated: 'true', calls: '1', rows: '0', totalMs: '1', meanMs: '1' }),
          item('longQuery', '4242', {
            statement: 'SELECT pg_sleep(99)',
            truncated: 'true',
            user: 'postgres',
            startedAt: '2026-01-01T00:00:00+00:00',
            seconds: '61',
          }),
        ],
      ),
    );
    expect(view.largest).toEqual([
      { schema: 'public', name: 'events', bytes: 4096, indexBytes: 1024, rowsEstimate: 12 },
      { schema: 'public', name: 'fresh', bytes: 0, indexBytes: 0, rowsEstimate: undefined },
    ]);
    expect(view.foreignKeys).toEqual([
      { schema: 'public', name: 'todos', constraint: 'todos_fk', columns: ['user, id', 'org'], target: 'public.users' },
    ]);
    expect(view.unusedIndexes).toEqual([
      { schema: 'public', name: 'todos_due', table: 'todos', bytes: 8192, servesForeignKey: true },
    ]);
    expect(view.statements).toEqual([
      { id: '-12', text: 'SELECT 1', truncated: false, calls: 4, totalMs: 250.5, meanMs: 62.63, share: 0.2505 },
      { id: '13', text: undefined, truncated: true, calls: 1, totalMs: 1, meanMs: 1, share: 0.001 },
    ]);
    expect(view.longQueries).toEqual([
      {
        pid: 4242,
        text: 'SELECT pg_sleep(99)',
        truncated: true,
        user: 'postgres',
        application: undefined,
        startedAt: '2026-01-01T00:00:00+00:00',
        seconds: 61,
      },
    ]);
    expect(view.foreignKeyCount).toBe(140);
    expect(view.unusedIndexCount).toBe(1);
    expect(view.statementsTracked).toBe(true);
    expect(view.statementsInstalled).toBe(true);
    expect(view.tablesSkipped).toBe(2);
    expect(view.ownActivityOnly).toBe(false);
  });
});

describe('apiView', () => {
  const role = (name: string, statementTimeout?: string) =>
    item('apiRole', name, statementTimeout === undefined ? {} : { statementTimeout });

  test('a role without its own limit has the one of the role the API signs in as', () => {
    const view = apiView(
      section('api', {}, [
        role('anon', '3s'),
        role('authenticated', '0'),
        role('authenticator', '8000'),
        role('service_role'),
        item('apiSchemas', 'public, graphql_public'),
      ]),
    );
    expect(view.roles).toEqual([
      { name: 'anon', limitMs: 3000, inherited: false, fallbackMs: 8000 },
      { name: 'authenticated', limitMs: 0, inherited: false, fallbackMs: 8000 },
      { name: 'service_role', limitMs: 8000, inherited: true, fallbackMs: 8000 },
    ]);
    expect(view.schemas).toEqual(['public', 'graphql_public']);
  });

  test('a limit it cannot read is not taken for none', () => {
    const { roles } = apiView(section('api', {}, [role('anon', '0x1.8'), role('service_role'), role('authenticator', '0x1.8')]));
    expect(roles).toEqual([
      { name: 'anon', limitMs: 'unreadable', inherited: false, fallbackMs: 'unreadable' },
      { name: 'service_role', limitMs: 'unreadable', inherited: true, fallbackMs: 'unreadable' },
    ]);
    const texts = ([undefined, 0, 'unreadable', 8000] as const).map((ms) => limitText(ms, tEn, createFormatters('en')));
    expect(new Set(texts).size).toBe(4);
  });

  test('says when no limit and no schemas are set', () => {
    const view = apiView(section('api', {}, [role('anon')]));
    expect(view).toEqual({ roles: [{ name: 'anon', limitMs: undefined, inherited: true, fallbackMs: undefined }],
      schemas: undefined,
    });
  });
});

describe('parseTimeout', () => {
  test('reads the units PostgreSQL accepts, milliseconds without one', () => {
    const cases: [string, number | undefined][] = [
      ['8s', 8000],
      ['2min', 120_000],
      ['1 h', 3_600_000],
      ['250ms', 250],
      ['15000', 15_000],
      ['1.5s', 1500],
      ['0', 0],
      ['soon', undefined],
    ];
    for (const [text, expected] of cases) expect(parseTimeout(text)).toBe(expected);
  });

  test('reads numbers as PostgreSQL does, and rounds them to whole milliseconds', () => {
    // Each is what PostgreSQL 17 answers after SET statement_timeout.
    const cases: [string, number | undefined][] = [
      ['8e3', 8000],
      ['0x10', 16],
      ['0x1e3', 483],
      ['010', 8],
      ['010.5', 10],
      ['.5s', 500],
      ['3.', 3],
      [' +5 s ', 5000],
      ['500us', 0],
      ['1500us', 2],
      ['2.5ms', 2],
      ['1.5min', 90_000],
      ['0.0001min', 0],
      ['1.0005s', 1000],
      ['-0', 0],
      ['08', undefined],
      ['5S', undefined],
      ['.', undefined],
      ['1e400', undefined],
      ['5 s x', undefined],
    ];
    expect(cases.map(([text]) => [text, parseTimeout(text)])).toEqual(cases);
  });
});

describe('formatDuration', () => {
  test('uses the largest unit that keeps the figure readable', () => {
    const format = createFormatters('en');
    expect(formatDuration(0.42, format)).toBe('0.42 ms');
    expect(formatDuration(62.63, format)).toBe('62.6 ms');
    expect(formatDuration(8000, format)).toBe('8 sec');
    expect(formatDuration(90_000, format)).toBe('1.5 min');
    expect(formatDuration(26 * 3_600_000, format)).toBe('26 hr');
  });
});

describe('jobsView', () => {
  test('tells a job that never ran from one whose run is out of reach', () => {
    const jobs = [
      item('job', 'sync', {
        id: '2',
        schedule: '* * * * *',
        active: 'true',
        lastRunAt: '2026-01-01T00:00:00+00:00',
        lastStatus: 'failed',
        lastMessage: 'ERROR',
      }),
      item('job', '', { id: '3', schedule: '@daily', active: 'false' }),
    ];
    const view = jobsView(section('jobs', { runsKnown: 1, olderRuns: 0 }, jobs));
    expect(view.jobs).toEqual([
      {
        id: '2',
        name: 'sync',
        schedule: '* * * * *',
        active: true,
        lastRunAt: new Date('2026-01-01T00:00:00Z'),
        status: 'failed',
        message: 'ERROR',
      },
      { id: '3', name: undefined, schedule: '@daily', active: false, lastRunAt: undefined, status: undefined, message: undefined },
    ]);
    expect(view.failed).toBe(1);
    expect(view.withoutRun).toBe('never');
    expect(jobsView(section('jobs', { runsKnown: 1, olderRuns: 1 })).withoutRun).toBe('notRecent');
    expect(jobsView(section('jobs', { runsKnown: 0, olderRuns: 0 })).withoutRun).toBe('unknown');
  });
});

describe('extensionsView', () => {
  const extensions = section('extensions', {}, [
    item('extension', 'pgcrypto', { version: '1.3', comment: 'cryptographic functions' }, 'extensions'),
    item('extension', 'postgis', { version: '3.3', newVersion: '3.5' }, 'public'),
    item('availableExtension', 'vector', { version: '0.8', comment: 'vector data type' }),
    item('availableExtension', 'pg_cron', { version: '1.6' }, 'pg_catalog'),
  ]);

  test('the available ones appear once something is searched for', () => {
    expect(extensionsView(extensions, '  ').installed.map((entry) => entry.name)).toEqual(['pgcrypto', 'postgis']);
    expect(extensionsView(extensions, '').available).toEqual([]);
    const found = extensionsView(extensions, 'VECTOR');
    expect(found.installed).toEqual([]);
    expect(found.available).toEqual([
      { name: 'vector', schema: undefined, version: '0.8', newVersion: undefined, comment: 'vector data type' },
    ]);
    const kept = extensionsView(extensions, '', new Set(['vector']));
    expect(kept.available.map((entry) => entry.name)).toEqual(['vector']);
    expect(extensionsView(extensions, 'crypto').installed.map((entry) => entry.name)).toEqual(['pgcrypto']);
  });
});
