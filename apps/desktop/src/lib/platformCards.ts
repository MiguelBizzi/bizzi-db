import type { Formatters } from '@db/i18n';
import type { PlatformGroup, PlatformItem, PlatformSection } from '@db/shared';
import type { T } from '../i18n';
import { isCurrent, metricValue, overviewSection, type GroupState } from './platformOverview';

type Groups = Record<PlatformGroup, GroupState>;

/**
 * The one notice the page shows. `left` is what the reader still has: `old` data, `some` parts
 * current and others old or missing, or `nothing`.
 */
export function pageFailure({
  essentials,
  details,
}: Groups): { cause: unknown; left: 'nothing' | 'old' | 'some' } | undefined {
  const failure = essentials.failure ?? details.failure;
  if (!failure) return undefined;
  const both = Boolean(essentials.failure && details.failure);
  const kept = [essentials, details].filter((group) => group.overview).length;
  const left = !both || kept === 1 ? 'some' : kept === 2 ? 'old' : 'nothing';
  return { cause: failure.cause, left };
}

export interface CountedSection {
  section?: PlatformSection;
  /** `tooLarge` and `uncounted` have no figures, only PostgreSQL's estimate. */
  state: 'counted' | 'counting' | 'tooLarge' | 'uncounted';
  error?: string;
}

/** The essentials count small tables; larger ones are left to the details. */
export function countedSection(id: string, { essentials, details }: Groups): CountedSection {
  const quick = essentials.overview && overviewSection(essentials.overview, id);
  if (!quick || quick.error !== undefined || metricValue(quick, 'beyondScan') !== 1) {
    return { section: quick, state: 'counted' };
  }
  const long = details.overview && overviewSection(details.overview, id);
  if (!long) return { section: quick, state: details.loading ? 'counting' : 'uncounted' };
  if (long.error !== undefined) return { section: quick, state: 'uncounted', error: long.error };
  return { section: long, state: metricValue(long, 'beyondScan') === 1 ? 'tooLarge' : 'counted' };
}

/** Whether what `countedSection` gives is the latest answer. */
export function sectionIsCurrent(id: string, groups: Groups): boolean {
  if (!isCurrent(groups.essentials)) return false;
  const { section } = countedSection(id, groups);
  return !groups.details.overview?.sections.includes(section!) || isCurrent(groups.details);
}

/** Whether a request to create a bucket can open its form yet. */
export function storageForNewBucket(groups: Groups): 'waiting' | 'ready' | 'missing' {
  if (groups.essentials.loading) return 'waiting';
  const { section } = countedSection('storage', groups);
  return section && section.error === undefined && isCurrent(groups.essentials) ? 'ready' : 'missing';
}

const OPTIONAL_SECTIONS: Record<string, string> = { jobs: 'pg_cron', vault: 'supabase_vault' };

/** Whether to hold a place for a section that is still loading. */
export function expectsSection(id: string, essentials: GroupState): boolean {
  const extension = OPTIONAL_SECTIONS[id];
  if (!extension) return true;
  const extensions = essentials.overview && overviewSection(essentials.overview, 'extensions');
  return Boolean(extensions?.items.some((item) => item.kind === 'extension' && item.name === extension));
}

/** The sections of a group that failed with nothing left to show. */
export function missingSections(
  sections: readonly { id: string; group: PlatformGroup }[],
  groups: Groups,
): string[] {
  return sections
    .filter(({ id, group }) => {
      const { failure, overview } = groups[group];
      return failure && !overview && expectsSection(id, groups.essentials);
    })
    .map(({ id }) => id);
}

/** `undefined` for no date, including PostgreSQL's `infinity`. */
function dateOf(text: string | undefined): Date | undefined {
  const date = new Date(text ?? NaN);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function numberOf(text: string | undefined): number | undefined {
  return text === undefined ? undefined : Number(text);
}

/** A metric that holds seconds since 1970. */
export function metricDate(section: PlatformSection, key: string): Date | undefined {
  const seconds = metricValue(section, key);
  return seconds === undefined ? undefined : new Date(seconds * 1000);
}

function ofKind<R>(section: PlatformSection, kind: string, read: (item: PlatformItem) => R): R[] {
  return section.items.filter((item) => item.kind === kind).map(read);
}

const identity = ({ schema = '', name }: PlatformItem) => ({ schema, name });

/** Migration tools name a version after the UTC time it was written. */
function migrationDate(version: string): Date | undefined {
  const parts = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/.exec(version);
  if (!parts) return undefined;
  const [, year, month, day, hour, minute, second] = parts;
  return dateOf(`${year}-${month}-${day}T${hour}:${minute}:${second}Z`);
}

const NEAR_LIMIT = 0.8;
/** Supabase's own advice is to keep it above this. */
const GOOD_HIT_RATIO = 0.99;
/** About 800 MB. The first reads after a start always miss. */
const ENOUGH_BLOCKS = 100_000;

export function projectView(section: PlatformSection) {
  const [server] = ofKind(section, 'server', (item) => item.name);
  const [migration] = ofKind(section, 'migration', ({ name, details }) => ({
    version: name,
    title: details.title,
    at: migrationDate(name),
  }));
  const connections = metricValue(section, 'connections');
  const maxConnections = metricValue(section, 'maxConnections');
  const hit = metricValue(section, 'blocksHit') ?? 0;
  const blocks = hit + (metricValue(section, 'blocksRead') ?? 0);
  // Rounded down, so that 100% means every block, and judged as it is shown.
  const cacheHitRatio = blocks > 0 ? Math.floor((hit * 1000) / blocks) / 1000 : undefined;
  return {
    version: server?.split(' ')[0],
    bytes: metricValue(section, 'databaseBytes'),
    connections,
    maxConnections,
    nearConnectionLimit: Boolean(connections && maxConnections && connections >= maxConnections * NEAR_LIMIT),
    cacheHitRatio,
    cacheHitLow: cacheHitRatio !== undefined && blocks >= ENOUGH_BLOCKS && cacheHitRatio < GOOD_HIT_RATIO,
    statsResetAt: metricDate(section, 'statsResetAt'),
    startedAt: metricDate(section, 'startedAt'),
    migration,
  };
}

export function authView(section: PlatformSection) {
  return {
    providers: ofKind(section, 'provider', ({ name, details }) => ({ name, users: Number(details.users) })),
    newest: ofKind(section, 'user', ({ details }) => ({
      id: details.id,
      contact: details.email ?? details.phone,
      provider: details.provider,
      anonymous: details.anonymous === 'true',
      unconfirmed: details.anonymous !== 'true' && details.confirmed !== 'true',
      /** The other flag also counts a confirmed phone. */
      emailUnconfirmed: details.email !== undefined && details.emailConfirmed === 'false',
      banned: details.bannedUntil !== undefined,
      bannedUntil: dateOf(details.bannedUntil),
      createdAt: dateOf(details.createdAt),
      lastSignInAt: dateOf(details.lastSignInAt),
    })),
  };
}

export type Severity = 'error' | 'warning' | 'info';

/** The ranks are the ones Supabase's own Security Advisor gives these findings. */
const SEVERITY: Record<string, Severity> = {
  openTable: 'error',
  bypassView: 'error',
  materializedView: 'warning',
  foreignTable: 'warning',
  definerFunction: 'warning',
  noPolicyTable: 'info',
};

export function securityFindings(section: PlatformSection) {
  const counts: Record<Severity, number> = { error: 0, warning: 0, info: 0 };
  for (const { kind } of section.items) {
    const severity = SEVERITY[kind];
    if (severity) counts[severity] += 1;
  }
  return {
    counts,
    functions: ofKind(section, 'definerFunction', (item) => ({
      ...identity(item),
      arguments: item.details.arguments,
      inputTypes: item.details.inputTypes,
      argumentTypes: item.details.argumentTypes,
      signature: `${item.schema}.${item.name}(${item.details.arguments})`,
      roles: item.details.roles.split(', '),
      fixedSearchPath: item.details.fixedSearchPath === 'true',
      isProcedure: item.details.procedure === 'true',
    })),
    noPolicy: ofKind(section, 'noPolicyTable', identity),
  };
}

export function performanceView(section: PlatformSection) {
  const allTime = metricValue(section, 'statementsMs');
  const foreignKeys = ofKind(section, 'unindexedForeignKey', (item) => ({
    ...identity(item),
    constraint: item.details.constraint,
    columns: JSON.parse(item.details.columns) as string[],
    target: `${item.details.targetSchema}.${item.details.target}`,
  }));
  const unusedIndexes = ofKind(section, 'unusedIndex', (item) => ({
    ...identity(item),
    table: item.details.table,
    bytes: Number(item.details.bytes),
    servesForeignKey: item.details.foreignKey === 'true',
  }));
  const longQueries = ofKind(section, 'longQuery', ({ name, details }) => ({
    pid: Number(name),
    /** Absent when the role cannot read it. The literals are replaced. */
    text: details.statement,
    truncated: details.truncated === 'true',
    user: details.user,
    application: details.application,
    /** With the pid, tells this query from a later one on the same connection. */
    startedAt: details.startedAt,
    seconds: Number(details.seconds),
  }));
  return {
    largest: ofKind(section, 'largestTable', (item) => ({
      ...identity(item),
      bytes: Number(item.details.bytes),
      indexBytes: Number(item.details.indexBytes),
      rowsEstimate: numberOf(item.details.rowsEstimate),
    })),
    foreignKeys,
    // The lists stop at a limit; the counts do not.
    foreignKeyCount: metricValue(section, 'unindexedForeignKeys') ?? foreignKeys.length,
    unusedIndexes,
    unusedIndexCount: metricValue(section, 'unusedIndexes') ?? unusedIndexes.length,
    unusedIndexBytes: metricValue(section, 'unusedIndexBytes') ?? 0,
    statements: ofKind(section, 'statement', ({ name, details }) => {
      const totalMs = Number(details.totalMs);
      return {
        id: name,
        text: details.statement,
        truncated: details.truncated === 'true',
        calls: Number(details.calls),
        totalMs,
        meanMs: Number(details.meanMs),
        share: allTime ? totalMs / allTime : undefined,
      };
    }),
    longQueries,
    longQueryCount: metricValue(section, 'longQueries') ?? longQueries.length,
    statementsTracked: metricValue(section, 'statementsTracked') === 1,
    statementsInstalled: metricValue(section, 'statementsInstalled') === 1,
    /** Tables another session has locked, left out of every list. */
    tablesSkipped: metricValue(section, 'tablesSkipped') ?? 0,
    statementsResetAt: metricDate(section, 'statementsResetAt'),
    statsResetAt: metricDate(section, 'statsResetAt'),
    ownActivityOnly: metricValue(section, 'ownActivityOnly') === 1,
  };
}

const TIMEOUT_UNITS: [unit: string, ms: number][] = [
  ['d', 86_400_000],
  ['h', 3_600_000],
  ['min', 60_000],
  ['s', 1000],
  ['ms', 1],
  ['us', 0.001],
];
const TIMEOUT = /^\s*([+-]?)(0[xX][\da-fA-F]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)\s*(us|ms|s|min|h|d)?\s*$/;
/** The largest value PostgreSQL's setting holds. */
export const LONGEST_LIMIT = 2_147_483_647;

/** As C does: a half goes to the even neighbour. */
function rint(value: number): number {
  const below = Math.floor(value);
  if (value - below !== 0.5) return Math.round(value);
  return below % 2 === 0 ? below : below + 1;
}

/** Whole milliseconds as PostgreSQL reads the setting, where 0 means no limit. */
export function parseTimeout(value: string): number | undefined {
  const [, sign, digits, unit] = TIMEOUT.exec(value) ?? [];
  if (digits === undefined) return undefined;
  // A whole number that starts with 0 is octal.
  const octal = /^0\d+$/.test(digits);
  if (octal && /[89]/.test(digits)) return undefined;
  const amount = octal ? parseInt(digits, 8) : Number(digits);
  const at = TIMEOUT_UNITS.findIndex(([name]) => name === unit);
  let ms = amount;
  if (at >= 0) {
    ms = amount * TIMEOUT_UNITS[at][1];
    const smaller = TIMEOUT_UNITS[at + 1]?.[1];
    if (smaller !== undefined) ms = rint(ms / smaller) * smaller;
  }
  ms = rint(ms);
  if (ms === 0) return 0;
  return sign === '-' || ms > LONGEST_LIMIT ? undefined : ms;
}

/**
 * Milliseconds, where 0 is no limit. `undefined` is not set, which leaves the server's default, and
 * `unreadable` is set to something the app does not understand.
 */
export type Limit = number | 'unreadable' | undefined;

export function limitText(limit: Limit, t: T, format: Formatters): string {
  if (limit === undefined) return t('platform.api.notSet');
  if (limit === 'unreadable') return t('platform.api.unreadable');
  return limit === 0 ? t('platform.api.noLimit') : exactDuration(limit, format);
}

const API_ROLES = ['anon', 'authenticated', 'service_role'];

export function apiView(section: PlatformSection) {
  const limits = new Map(ofKind(section, 'apiRole', ({ name, details }) => [name, details.statementTimeout] as const));
  const limitOf = (role: string): Limit => {
    const value = limits.get(role);
    return value === undefined ? undefined : (parseTimeout(value) ?? 'unreadable');
  };
  const [schemas] = ofKind(section, 'apiSchemas', ({ name }) =>
    name
      .split(',')
      .map((schema) => schema.trim())
      .filter(Boolean),
  );
  const fallbackMs = limitOf('authenticator');
  return {
    roles: API_ROLES.filter((name) => limits.has(name)).map((name) => {
      const inherited = limits.get(name) === undefined;
      return { name, limitMs: inherited ? fallbackMs : limitOf(name), inherited, fallbackMs };
    }),
    /** Absent when the database does not say, as the dashboard then holds the setting. */
    schemas,
  };
}

/** In the largest unit that needs no rounding: a limit is a setting, not a measurement. */
export function exactDuration(ms: number, format: Formatters): string {
  const units = [['hour', 3_600_000], ['minute', 60_000], ['second', 1000]] as const;
  const [unit, size] = units.find(([, size]) => ms % size === 0) ?? (['millisecond', 1] as const);
  return format.number(ms / size, { style: 'unit', unit });
}

export function formatDuration(ms: number, format: Formatters): string {
  const [unit, size] =
    ms >= 3_600_000
      ? (['hour', 3_600_000] as const)
      : ms >= 60_000
        ? (['minute', 60_000] as const)
        : ms >= 1000
          ? (['second', 1000] as const)
          : (['millisecond', 1] as const);
  const value = ms / size;
  return format.number(value, { style: 'unit', unit, maximumFractionDigits: value < 1 ? 2 : 1 });
}

export function jobsView(section: PlatformSection) {
  const jobs = ofKind(section, 'job', ({ name, details }) => ({
    id: details.id,
    name: name || undefined,
    schedule: details.schedule,
    active: details.active === 'true',
    lastRunAt: dateOf(details.lastRunAt),
    /** As `pg_cron` words it: `succeeded`, `failed`, `running`, `starting`… */
    status: details.lastStatus as string | undefined,
    message: details.lastMessage as string | undefined,
  }));
  const known = metricValue(section, 'runsKnown') === 1;
  return {
    jobs,
    failed: jobs.filter((job) => job.status === 'failed').length,
    /** What it means that a job has no last run. */
    withoutRun: !known ? 'unknown' : metricValue(section, 'olderRuns') === 1 ? 'notRecent' : 'never',
  } as const;
}

const NONE: ReadonlySet<string> = new Set();

/** The ones that could be installed are many, so they show only in answer to a search. `kept` always do. */
export function extensionsView(section: PlatformSection, query: string, kept = NONE) {
  const wanted = query.trim().toLowerCase();
  const list = (kind: string, all: boolean) =>
    ofKind(section, kind, ({ name, schema, details }) => ({
      name,
      schema,
      version: details.version,
      newVersion: details.newVersion as string | undefined,
      comment: details.comment as string | undefined,
    })).filter(
      ({ name, comment = '' }) => kept.has(name) || (all && `${name} ${comment}`.toLowerCase().includes(wanted)),
    );
  return { installed: list('extension', true), available: list('availableExtension', wanted !== '') };
}
