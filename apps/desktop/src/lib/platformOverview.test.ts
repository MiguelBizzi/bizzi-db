import { describe, expect, test } from 'bun:test';
import type { PlatformGroup, PlatformItem, PlatformOverview, PlatformSection } from '@db/shared';
import { tEn, translatorFor } from '../i18n';
import type { TableSchema } from '../types';
import { enableRowSecurityStep, publicationStep } from './accessChanges';
import {
  REALTIME_PUBLICATION,
  sectionError,
  bucketFilter,
  bucketsOf,
  cachedOverview,
  createOverviewCache,
  createOverviewLoader,
  isCurrent,
  isRestricted,
  isStale,
  findTable,
  metricValue,
  overviewSection,
  overviewStatus,
  publishableTables,
  realtimeView,
  securityView,
  type GroupState,
  type OverviewState,
} from './platformOverview';
import type { StagedSchemaChange } from './schemaQueue';

const table = (schema: string, name: string, extra: Partial<TableSchema> = {}): TableSchema => ({
  id: `${schema}.${name}`,
  schema,
  name,
  rowCount: 0,
  sizeMb: 0,
  tags: [],
  columns: [],
  indexes: [],
  createdAt: '',
  updatedAt: '',
  ...extra,
});

const section = (id: string, extra: Partial<PlatformSection> = {}): PlatformSection => ({
  id,
  metrics: [],
  items: [],
  ...extra,
});

const item = (kind: string, name: string, schema?: string, details: Record<string, string> = {}): PlatformItem => ({
  kind,
  name,
  schema,
  details,
});

const realtime = (allTables: number, ...names: string[]) =>
  section('realtime', {
    metrics: [
      { key: 'allTables', value: allTables },
      { key: 'exists', value: 1 },
    ],
    items: names.map((name) => item('publishedTable', name, 'public', { direct: 'true' })),
  });

const noPublication = section('realtime', {
  metrics: [
    { key: 'allTables', value: 0 },
    { key: 'exists', value: 0 },
  ],
});

const overviewOf = (...sections: PlatformSection[]): PlatformOverview => ({ sections });

const todos = table('public', 'todos', { rowSecurity: false, policies: [] });
const posts = table('public', 'posts', { rowSecurity: false, policies: [] });
const view = table('public', 'titles', { isView: true });
const users = table('auth', 'users', { managed: true });
const tables = [todos, posts, view, users];

const publish = (target: TableSchema, published: boolean, current: boolean) =>
  publicationStep(target, REALTIME_PUBLICATION, published, current, 'Supabase', tEn);

const staged = (target: TableSchema, published: boolean): StagedSchemaChange => {
  const step = publish(target, published, !published);
  if (step.kind !== 'stage') throw new Error('expected a staged change');
  return step.change;
};

describe('publishableTables', () => {
  test('leaves out views, managed tables and published tables', () => {
    expect(publishableTables(tables, overviewOf(realtime(0, 'todos')))).toEqual([posts]);
  });

  test('offers nothing when the publication includes every table', () => {
    expect(publishableTables(tables, overviewOf(realtime(1)))).toEqual([]);
  });

  test('offers nothing when the publication does not exist', () => {
    expect(publishableTables(tables, overviewOf(noPublication))).toEqual([]);
  });

  test('offers nothing when the publication could not be read', () => {
    expect(publishableTables(tables, overviewOf(section('realtime', { error: 'denied' })))).toEqual([]);
    expect(publishableTables(tables, overviewOf())).toEqual([]);
  });
});

describe('publicationStep', () => {
  test('stages adding a table under its publication key', () => {
    expect(staged(posts, true)).toEqual({
      key: 'publication:supabase_realtime:public.posts',
      tableId: 'public.posts',
      objectKind: 'publication',
      action: 'add',
      schema: 'public',
      name: 'posts',
      title: 'Add posts to Realtime',
      sql: 'ALTER PUBLICATION "supabase_realtime" ADD TABLE "public"."posts";',
      transactional: true,
      warnings: [],
    });
  });

  test('stages removing a table', () => {
    const change = staged(todos, false);
    expect(change.action).toBe('drop');
    expect(change.title).toBe('Remove todos from Realtime');
    expect(change.sql).toBe('ALTER PUBLICATION "supabase_realtime" DROP TABLE "public"."todos";');
  });

  test('asking for the current state withdraws the staged change', () => {
    expect(publish(todos, true, true)).toEqual({
      kind: 'unstage',
      key: 'publication:supabase_realtime:public.todos',
    });
  });
});

describe('realtimeView', () => {
  test('lists published tables, marking staged removals and additions', () => {
    const shown = realtimeView(tables, overviewOf(realtime(0, 'todos')), [staged(todos, false), staged(posts, true)]);
    expect(shown.allTables).toBe(false);
    expect(shown.rows.map((row) => [row.name, row.published, row.staged])).toEqual([
      ['todos', true, 'remove'],
      ['posts', false, 'add'],
    ]);
    expect(shown.addable).toEqual([]);
  });

  test('offers the tables that are neither published nor staged', () => {
    expect(realtimeView(tables, overviewOf(realtime(0, 'todos')), []).addable).toEqual([posts]);
  });

  test('a staged addition that is already published is listed once', () => {
    const shown = realtimeView(tables, overviewOf(realtime(0, 'posts')), [staged(posts, true)]);
    expect(shown.rows.map((row) => [row.name, row.staged])).toEqual([['posts', undefined]]);
  });

  test('a published table outside the loaded schema can still be removed', () => {
    const [row] = realtimeView([], overviewOf(realtime(0, 'ghost')), []).rows;
    expect(row.target).toEqual({ id: 'public.ghost', schema: 'public', name: 'ghost' });
  });

  test('a table included without being added by name cannot be removed', () => {
    const section = realtime(0, 'todos');
    section.items.push(item('publishedTable', 'posts', 'public', { direct: 'false' }));
    const rows = realtimeView(tables, overviewOf(section), []).rows;
    expect(rows.map((row) => [row.name, row.removable])).toEqual([
      ['todos', true],
      ['posts', false],
    ]);
  });

  test('reports a missing publication and lists nothing, staged additions included', () => {
    const shown = realtimeView(tables, overviewOf(noPublication), [staged(posts, true)]);
    expect(shown).toEqual({ missing: true, allTables: false, rows: [], addable: [] });
    expect(realtimeView(tables, overviewOf(realtime(0)), []).missing).toBe(false);
  });

  test('has no rows to change when every table is included', () => {
    const shown = realtimeView(tables, overviewOf(realtime(1, 'todos')), []);
    expect(shown.allTables).toBe(true);
    expect(shown.addable).toEqual([]);
  });
});

describe('securityView', () => {
  const security = section('security', {
    items: [
      item('openTable', 'todos', 'public'),
      item('openTable', 'ghost', 'public'),
      item('bypassView', 'titles', 'public'),
      item('materializedView', 'totals', 'public'),
      item('foreignTable', 'remote', 'public'),
    ],
  });

  test('separates open tables from bypass views and finds the loaded table', () => {
    const shown = securityView(tables, security, [], 'Supabase');
    expect(shown.openTables.map((row) => [row.name, row.table?.id, row.enabling])).toEqual([
      ['todos', 'public.todos', false],
      ['ghost', undefined, false],
    ]);
    expect(shown.bypassViews.map((entry) => entry.name)).toEqual(['titles']);
    expect(shown.unprotected).toEqual([
      { schema: 'public', name: 'totals', kind: 'materializedView' },
      { schema: 'public', name: 'remote', kind: 'foreignTable' },
    ]);
  });

  test('takes the staged state from the change, whatever the cached schema says', () => {
    const change = enableRowSecurityStep(todos, 'Supabase', tEn);
    if (change.kind !== 'stage') throw new Error('expected a staged change');
    for (const rowSecurity of [true, undefined]) {
      const cached = [table('public', 'todos', { rowSecurity })];
      expect(securityView(cached, security, [change.change], 'Supabase').openTables[0].enabling).toBe(true);
    }
    const [withoutSchema] = securityView([], security, [change.change], 'Supabase').openTables;
    expect(withoutSchema).toMatchObject({ enabling: true, stagedKey: 'rls:public.todos' });
  });

  test('marks a table whose row level security is staged', () => {
    const change: StagedSchemaChange = {
      key: 'rls:public.todos',
      tableId: 'public.todos',
      objectKind: 'rowSecurity',
      action: 'alter',
      schema: 'public',
      name: 'todos',
      title: '',
      sql: 'ALTER TABLE "public"."todos" ENABLE ROW LEVEL SECURITY;',
      transactional: true,
      warnings: ['careful'],
    };
    const [row] = securityView(tables, security, [change], 'Supabase').openTables;
    expect(row.enabling).toBe(true);
    expect(row.warnings).toEqual(['careful']);
  });
});

describe('overview lookups', () => {
  const storage = section('storage', {
    metrics: [{ key: 'buckets', value: 2 }],
    items: [
      item('bucket', 'avatars', undefined, {
        id: 'avatars',
        public: 'true',
        fileSizeLimit: '1048576',
        allowedMimeTypes: 'image/png',
        objects: '3',
        bytes: '2048',
        lastUploadAt: '2026-01-01T00:00:00+00:00',
      }),
      item('bucket', 'files', undefined, { id: 'f1' }),
    ],
  });

  test('reads sections, metrics and tables', () => {
    expect(overviewSection(overviewOf(storage), 'storage')).toBe(storage);
    expect(overviewSection(overviewOf(), 'storage')).toBeUndefined();
    expect(metricValue(storage, 'buckets')).toBe(2);
    expect(metricValue(storage, 'missing')).toBeUndefined();
    expect(findTable(tables, 'auth', 'users')).toBe(users);
    expect(findTable(tables, 'public', 'users')).toBeUndefined();
  });

  test('reads bucket details, leaving absent limits unset', () => {
    expect(bucketsOf(storage)).toEqual([
      {
        id: 'avatars',
        name: 'avatars',
        isPublic: true,
        sizeLimit: 1048576,
        mimeTypes: 'image/png',
        objects: 3,
        bytes: 2048,
        lastUploadAt: '2026-01-01T00:00:00+00:00',
      },
      { id: 'f1', name: 'files' },
    ]);
  });

  test('tells a bucket without limits from a project that does not say', () => {
    const known = [
      { key: 'sizeLimitsKnown', value: 1 },
      { key: 'fileTypesKnown', value: 1 },
    ];
    const items = [item('bucket', 'files', undefined, { id: 'f1' })];
    expect(bucketsOf({ id: 'storage', metrics: known, items })).toEqual([
      { id: 'f1', name: 'files', sizeLimit: null, mimeTypes: null },
    ]);
    const unknown = known.map(({ key }) => ({ key, value: 0 }));
    expect(bucketsOf({ id: 'storage', metrics: unknown, items })).toEqual([{ id: 'f1', name: 'files' }]);
  });

  test('a bucket opens as an equality filter on bucket_id', () => {
    expect(bucketFilter('f1', 'filter-1')).toEqual({
      id: 'filter-1',
      column: 'bucket_id',
      operator: '=',
      value: 'f1',
      enabled: true,
    });
  });
});

describe('overview state', () => {
  const overview = overviewOf();
  const failure = { cause: 'gone' };
  const state = (essentials: GroupState, details: GroupState): OverviewState => ({
    connectionId: 'a',
    groups: { essentials, details },
  });

  test('content is stale only when a failed refresh left it on screen', () => {
    expect(isStale({ overview, failure, loading: false })).toBe(true);
    expect(isStale({ failure, loading: false })).toBe(false);
    expect(isStale({ overview, loading: true })).toBe(false);
  });

  test('is current only once the latest read has answered', () => {
    expect(isCurrent({ overview, loading: false })).toBe(true);
    expect(isCurrent({ overview, loading: true })).toBe(false);
    expect(isCurrent({ overview, failure, loading: false })).toBe(false);
    expect(isCurrent({ failure, loading: false })).toBe(false);
  });

  test('is refreshing only when what is on screen is being read again', () => {
    const waiting = { loading: true };
    const filled = { overview, loading: false };
    const refreshing = { overview, loading: true };
    const failed = { failure, loading: false };
    expect(overviewStatus(state(waiting, waiting))).toBe('loading');
    expect(overviewStatus(state(waiting, filled))).toBe('loading');
    expect(overviewStatus(state(filled, waiting))).toBe('loading');
    expect(overviewStatus(state(failed, waiting))).toBe('loading');
    expect(overviewStatus(state(refreshing, filled))).toBe('refreshing');
    expect(overviewStatus(state(refreshing, waiting))).toBe('refreshing');
    expect(overviewStatus(state(filled, failed))).toBeUndefined();
  });

  test('reads whether a section was counted under row level security', () => {
    expect(isRestricted(section('auth', { metrics: [{ key: 'restricted', value: 1 }] }))).toBe(true);
    expect(isRestricted(section('auth', { metrics: [{ key: 'restricted', value: 0 }] }))).toBe(false);
    expect(isRestricted(section('extensions'))).toBe(false);
  });
});

describe('createOverviewLoader', () => {
  interface Request {
    id: string;
    resolve: (value: PlatformOverview) => void;
    reject: (cause: unknown) => void;
  }
  function harness(cache = createOverviewCache()) {
    const pending: Record<PlatformGroup, Request[]> = { essentials: [], details: [] };
    const states: OverviewState[] = [];
    const load = createOverviewLoader(
      (id, group) => new Promise((resolve, reject) => pending[group].push({ id, resolve, reject })),
      cache,
      (state) => states.push(state),
    );
    const shown = () => states[states.length - 1];
    return { cache, pending, load, shown, essentials: () => shown().groups.essentials };
  }
  const first = overviewOf(section('auth'));
  const second = overviewOf(section('storage'));
  const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

  test('keeps the old content while refreshing and when the refresh fails', async () => {
    const { pending, load, essentials } = harness();
    void load('a');
    expect(essentials()).toEqual({ loading: true });
    pending.essentials[0].resolve(first);
    await settled();
    expect(essentials()).toEqual({ overview: first, loading: false });

    void load('a');
    expect(essentials()).toEqual({ overview: first, loading: true });
    pending.essentials[1].reject('gone');
    await settled();
    expect(essentials()).toEqual({ overview: first, failure: { cause: 'gone' }, loading: false });
  });

  test('an unreachable server leaves the last answer cached, and a retry replaces it', async () => {
    const unreached = 'Could not reach the server: Connection refused (os error 61)';
    const { cache, pending, load, essentials } = harness();
    void load('a');
    pending.essentials[0].reject(unreached);
    await settled();
    expect(essentials()).toEqual({ failure: { cause: unreached }, loading: false });

    void load('a');
    expect(essentials()).toEqual({ loading: true });
    pending.essentials[1].resolve(first);
    await settled();
    void load('a');
    pending.essentials[2].reject(unreached);
    await settled();
    expect(essentials()).toEqual({ overview: first, failure: { cause: unreached }, loading: false });
    expect(cachedOverview(cache, 'a').groups.essentials.overview).toBe(first);
  });

  test('an answer with one unreadable section is the new answer', async () => {
    const { cache, pending, load, essentials } = harness();
    void load('a');
    pending.essentials[0].resolve(first);
    await settled();
    const partly = overviewOf(section('auth', { error: 'permission denied for schema auth' }), section('storage'));
    void load('a');
    pending.essentials[1].resolve(partly);
    await settled();
    expect(essentials()).toEqual({ overview: partly, loading: false });
    expect(cachedOverview(cache, 'a').groups.essentials.overview).toBe(partly);
  });

  test('a rejection with no value still counts as a failure', async () => {
    const { pending, load, essentials } = harness();
    void load('a');
    pending.essentials[0].reject(undefined);
    await settled();
    expect(essentials()).toEqual({ failure: { cause: undefined }, loading: false });
  });

  test('shows each group as it arrives', async () => {
    const { pending, load, shown } = harness();
    void load('a');
    pending.essentials[0].resolve(first);
    await settled();
    expect(shown().groups).toEqual({ essentials: { overview: first, loading: false }, details: { loading: true } });

    pending.details[0].reject('slow');
    await settled();
    expect(shown().groups).toEqual({
      essentials: { overview: first, loading: false },
      details: { failure: { cause: 'slow' }, loading: false },
    });
  });

  test('a failure of the essentials leaves the details to arrive', async () => {
    const { pending, load, shown } = harness();
    void load('a');
    pending.essentials[0].reject('gone');
    pending.details[0].resolve(second);
    await settled();
    expect(shown().groups.essentials.failure).toEqual({ cause: 'gone' });
    expect(shown().groups.details).toEqual({ overview: second, loading: false });
  });

  test('drops the content of another connection', async () => {
    const { pending, load, shown, essentials } = harness();
    void load('a');
    pending.essentials[0].resolve(first);
    await settled();
    void load('b');
    expect(shown().connectionId).toBe('b');
    expect(essentials()).toEqual({ loading: true });
  });

  test('a slow response for a previous connection is ignored', async () => {
    const { pending, load, shown, essentials } = harness();
    void load('a');
    void load('b');
    pending.essentials[1].resolve(second);
    await settled();
    pending.essentials[0].resolve(first);
    await settled();
    expect(shown().connectionId).toBe('b');
    expect(essentials()).toEqual({ overview: second, loading: false });
  });

  test('an older response or failure for the same connection is ignored', async () => {
    for (const late of ['resolve', 'reject'] as const) {
      const { cache, pending, load, essentials } = harness();
      void load('a');
      void load('a');
      pending.essentials[1].resolve(second);
      await settled();
      pending.essentials[0][late](first);
      await settled();
      expect(essentials()).toEqual({ overview: second, loading: false });
      expect(cachedOverview(cache, 'a').groups.essentials.overview).toBe(second);
    }
  });

  test('a new page starts from what the last one read, still busy', async () => {
    const before = harness();
    void before.load('a');
    before.pending.essentials[0].resolve(first);
    await settled();

    expect(cachedOverview(before.cache, 'a').groups).toEqual({
      essentials: { overview: first, loading: true },
      details: { loading: true },
    });
    const after = harness(before.cache);
    void after.load('a');
    expect(after.essentials()).toEqual({ overview: first, loading: true });
  });

  test('the late answer of a closed page does not replace the newer one', async () => {
    const closed = harness();
    void closed.load('a');
    const open = harness(closed.cache);
    void open.load('a');
    open.pending.essentials[0].resolve(second);
    await settled();
    closed.pending.essentials[0].resolve(first);
    await settled();
    expect(cachedOverview(closed.cache, 'a').groups.essentials.overview).toBe(second);
  });

  test('a forgotten connection starts empty and the others keep theirs', async () => {
    const { cache, pending, load } = harness();
    for (const id of ['a', 'b']) void load(id);
    for (const request of pending.essentials) request.resolve(first);
    await settled();
    cache.forget(['a']);
    expect(cachedOverview(cache, 'a').groups.essentials).toEqual({ loading: true });
    expect(cachedOverview(cache, 'b').groups.essentials.overview).toBe(first);
  });

  test('an answer asked for before the connection was forgotten is not kept', async () => {
    const { cache, pending, load } = harness();
    void load('a');
    cache.forget(['a']);
    pending.essentials[0].resolve(first);
    await settled();
    expect(cachedOverview(cache, 'a').groups.essentials).toEqual({ loading: true });

    void load('a');
    pending.essentials[1].resolve(second);
    await settled();
    expect(cachedOverview(cache, 'a').groups.essentials.overview).toBe(second);
  });
});

describe('sectionError', () => {
  test('translates a message the app wrote and keeps the server’s own', () => {
    const { t } = translatorFor('pt-BR');
    expect(sectionError('Could not reach the server: Connection refused (os error 61)', t)).toBe(
      'Não foi possível acessar o servidor: Connection refused (os error 61)'
    );
    expect(sectionError('permission denied for schema auth', t)).toBe('permission denied for schema auth');
  });
});
