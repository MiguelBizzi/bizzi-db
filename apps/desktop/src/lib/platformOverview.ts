import type { PlatformGroup, PlatformOverview, PlatformSection } from '@db/shared';
import type { T } from '../i18n';
import type { DatabaseDialect, FilterClause, TableSchema } from '../types';
import { accessDdlFor } from './ddl/registry';
import { localizeInvokeError } from './rustMessages';
import { publicationKey, type StagedSchemaChange } from './schemaQueue';

export const REALTIME_PUBLICATION = 'supabase_realtime';

export type OverviewTarget = Pick<TableSchema, 'id' | 'schema' | 'name'>;

export function overviewSection(overview: PlatformOverview, id: string): PlatformSection | undefined {
  return overview.sections.find((section) => section.id === id);
}

/** A section's error is a message the app wrote or one from the server, which stays as it came. */
export function sectionError(error: string, t: T): string {
  return localizeInvokeError(error, t);
}

export function metricValue(section: PlatformSection, key: string): number | undefined {
  return section.metrics.find((metric) => metric.key === key)?.value;
}

export function findTable(tables: TableSchema[], schema: string, name: string): TableSchema | undefined {
  return tables.find((table) => table.schema === schema && table.name === name);
}

/** The role reads this section under row level security, so it may not see every row. */
export function isRestricted(section: PlatformSection): boolean {
  return metricValue(section, 'restricted') === 1;
}

export function publishableTables(tables: TableSchema[], overview: PlatformOverview): TableSchema[] {
  const realtime = overviewSection(overview, 'realtime');
  if (!realtime || realtime.error !== undefined) return [];
  if (metricValue(realtime, 'exists') === 0 || metricValue(realtime, 'allTables') === 1) return [];
  return tables.filter(
    (table) =>
      !table.isView &&
      !table.managed &&
      !realtime.items.some((item) => item.schema === table.schema && item.name === table.name),
  );
}

export interface PublishedRow {
  schema: string;
  name: string;
  /** What a publication change is staged against, whether or not the table is in the loaded schema. */
  target: OverviewTarget;
  published: boolean;
  /** False for a table published through its schema or parent, which cannot be dropped by name. */
  removable: boolean;
  staged?: 'add' | 'remove';
}

export function realtimeView(
  tables: TableSchema[],
  overview: PlatformOverview,
  stagedChanges: StagedSchemaChange[],
): { missing: boolean; allTables: boolean; rows: PublishedRow[]; addable: TableSchema[] } {
  const section = overviewSection(overview, 'realtime');
  if (section && metricValue(section, 'exists') === 0) {
    return { missing: true, allTables: false, rows: [], addable: [] };
  }
  const staged = new Map(stagedChanges.map((change) => [change.key, change]));
  const target = (schema: string, name: string): OverviewTarget =>
    findTable(tables, schema, name) ?? { id: `${schema}.${name}`, schema, name };
  const stagedFor = (table: OverviewTarget) => staged.get(publicationKey(REALTIME_PUBLICATION, table));

  const rows: PublishedRow[] = (section?.items ?? []).map((item) => {
    const table = target(item.schema ?? '', item.name);
    return {
      schema: table.schema,
      name: table.name,
      target: table,
      published: true,
      removable: item.details.direct === 'true',
      staged: stagedFor(table)?.action === 'drop' ? 'remove' : undefined,
    };
  });
  for (const change of stagedChanges) {
    if (change.objectKind !== 'publication' || change.action !== 'add') continue;
    if (rows.some((row) => row.schema === change.schema && row.name === change.name)) continue;
    rows.push({
      schema: change.schema,
      name: change.name,
      target: target(change.schema, change.name),
      published: false,
      removable: true,
      staged: 'add',
    });
  }
  return {
    missing: false,
    allTables: Boolean(section && metricValue(section, 'allTables') === 1),
    rows,
    addable: publishableTables(tables, overview).filter((table) => !stagedFor(table)),
  };
}

export interface OpenTableRow {
  schema: string;
  name: string;
  table?: TableSchema;
  enabling: boolean;
  /** The staged change to withdraw, while `enabling`. */
  stagedKey?: string;
  warnings: string[];
}

/** What row level security cannot cover, listed because the API's roles can read it. */
export interface UnprotectedRow {
  schema: string;
  name: string;
  kind: 'materializedView' | 'foreignTable';
}

export function securityView(
  tables: TableSchema[],
  section: PlatformSection,
  stagedChanges: StagedSchemaChange[],
  dialect: DatabaseDialect,
): { openTables: OpenTableRow[]; bypassViews: { schema: string; name: string }[]; unprotected: UnprotectedRow[] } {
  const openTables = section.items
    .filter((item) => item.kind === 'openTable')
    .map((item): OpenTableRow => {
      const schema = item.schema ?? '';
      const enable = accessDdlFor(dialect)?.setRowSecurity({ schema, name: item.name }, true);
      const staged = stagedChanges.find((change) => change.objectKind === 'rowSecurity' && change.sql === enable);
      return {
        schema,
        name: item.name,
        table: findTable(tables, schema, item.name),
        enabling: Boolean(staged),
        stagedKey: staged?.key,
        warnings: staged?.warnings ?? [],
      };
    });
  const bypassViews = section.items
    .filter((item) => item.kind === 'bypassView')
    .map((item) => ({ schema: item.schema ?? '', name: item.name }));
  const unprotected = section.items.flatMap(({ kind, schema = '', name }): UnprotectedRow[] =>
    kind === 'materializedView' || kind === 'foreignTable' ? [{ schema, name, kind }] : [],
  );
  return { openTables, bypassViews, unprotected };
}

export interface Bucket {
  id: string;
  name: string;
  isPublic?: boolean;
  /** Bytes. `null` is no limit; absent, like the next one, when the project does not say. */
  sizeLimit?: number | null;
  /** `null` is any type. */
  mimeTypes?: string | null;
  /** Absent, like the next two, while the files are not counted. */
  objects?: number;
  bytes?: number;
  lastUploadAt?: string;
}

export function bucketsOf(section: PlatformSection): Bucket[] {
  const unset = (known: string) => (metricValue(section, known) === 1 ? null : undefined);
  const [noLimit, anyType] = [unset('sizeLimitsKnown'), unset('fileTypesKnown')];
  return section.items
    .filter((item) => item.kind === 'bucket')
    .map(({ name, details }) => ({
      id: details.id ?? name,
      name,
      isPublic: details.public === undefined ? undefined : details.public === 'true',
      sizeLimit: details.fileSizeLimit === undefined ? noLimit : Number(details.fileSizeLimit),
      mimeTypes: details.allowedMimeTypes ?? anyType,
      objects: details.objects === undefined ? undefined : Number(details.objects),
      bytes: details.bytes === undefined ? undefined : Number(details.bytes),
      lastUploadAt: details.lastUploadAt,
    }));
}

export function bucketFilter(bucketId: string, filterId: string): FilterClause {
  return { id: filterId, column: 'bucket_id', operator: '=', value: bucketId, enabled: true };
}

const GROUPS: PlatformGroup[] = ['essentials', 'details'];

export interface GroupState {
  overview?: PlatformOverview;
  /** Wrapped so that a rejection with no value still counts as a failure. */
  failure?: { cause: unknown };
  loading: boolean;
}

export interface OverviewState {
  connectionId: string;
  groups: Record<PlatformGroup, GroupState>;
}

export function isStale(group: GroupState): boolean {
  return Boolean(group.failure && group.overview);
}

/** Only then can a change be staged: one already applied would still look unapplied before that. */
export function isCurrent(group: GroupState): boolean {
  return Boolean(group.overview && !group.failure && !group.loading);
}

export function overviewStatus({ groups }: OverviewState): 'loading' | 'refreshing' | undefined {
  const loading = Object.values(groups).filter((group) => group.loading);
  if (loading.length === 0) return undefined;
  return loading.some((group) => group.overview) ? 'refreshing' : 'loading';
}

/**
 * The last answer of each connection, so that reopening the page shows it at once. An overview can
 * hold a project's personal data: it stays in memory and is forgotten with its connection.
 */
export function createOverviewCache() {
  let requests = 0;
  const answers = new Map<string, { overview: PlatformOverview; request: number }>();
  /** The last request made before each connection was forgotten; those may still be answered. */
  const forgotten = new Map<string, number>();
  const key = (connectionId: string, group: PlatformGroup) => `${group}:${connectionId}`;
  return {
    get: (connectionId: string, group: PlatformGroup) => answers.get(key(connectionId, group))?.overview,
    /** Numbers a request, so that `put` can tell a late answer from a newer one. */
    begin: () => ++requests,
    put(connectionId: string, group: PlatformGroup, request: number, overview: PlatformOverview) {
      const newest = answers.get(key(connectionId, group))?.request ?? forgotten.get(connectionId) ?? 0;
      if (request > newest) answers.set(key(connectionId, group), { overview, request });
    },
    forget(connectionIds: string[]) {
      for (const id of connectionIds) {
        forgotten.set(id, requests);
        for (const group of GROUPS) answers.delete(key(id, group));
      }
    },
  };
}

export type OverviewCache = ReturnType<typeof createOverviewCache>;

export const overviewCache = createOverviewCache();

/** What the page shows before its own answers arrive. */
export function cachedOverview(cache: OverviewCache, connectionId: string): OverviewState {
  const group = (id: PlatformGroup): GroupState => {
    const overview = cache.get(connectionId, id);
    return overview ? { overview, loading: true } : { loading: true };
  };
  return { connectionId, groups: { essentials: group('essentials'), details: group('details') } };
}

/**
 * Loads overviews so that only the latest request is shown: a slow response for another connection,
 * or an older one for the same connection, is dropped. A refresh keeps what is already shown.
 */
export function createOverviewLoader(
  fetchOverview: (connectionId: string, group: PlatformGroup) => Promise<PlatformOverview>,
  cache: OverviewCache,
  emit: (state: OverviewState) => void,
): (connectionId: string) => Promise<void> {
  let latest = 0;
  return async (connectionId) => {
    const load = ++latest;
    let state = cachedOverview(cache, connectionId);
    emit(state);
    const settle = (group: PlatformGroup, next: GroupState) => {
      if (load !== latest) return;
      state = { ...state, groups: { ...state.groups, [group]: next } };
      emit(state);
    };
    await Promise.all(
      GROUPS.map(async (group) => {
        const { overview: kept } = state.groups[group];
        const request = cache.begin();
        try {
          const overview = await fetchOverview(connectionId, group);
          cache.put(connectionId, group, request, overview);
          settle(group, { overview, loading: false });
        } catch (cause) {
          settle(group, { ...(kept && { overview: kept }), failure: { cause }, loading: false });
        }
      }),
    );
  };
}
