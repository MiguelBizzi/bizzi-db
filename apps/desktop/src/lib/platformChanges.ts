import type { Formatters } from '@db/i18n';
import type { T } from '../i18n';
import type { DatabaseDialect } from '../types';
import type { AccessStep } from './accessChanges';
import { platformDdlFor } from './ddl/registry';
import { UNTOUCHED } from './ddl/supabase/platformDdl';
import type { BanLength, BucketSettings, PlatformDdl, RoutineRef } from './ddl/types';
import { exactDuration, LONGEST_LIMIT, type Limit } from './platformCards';
import type { Bucket, UnprotectedRow } from './platformOverview';
import type { TableRef } from './schemaChange';
import type { StagedSchemaChange } from './schemaQueue';

export interface ChangeContext {
  dialect: DatabaseDialect;
  t: T;
  format: Formatters;
}

type Draft = Pick<StagedSchemaChange, 'objectKind' | 'action' | 'name' | 'title'> &
  Partial<Pick<StagedSchemaChange, 'schema' | 'parent' | 'warnings'>>;

function stage(key: string, { dialect }: ChangeContext, sql: (ddl: PlatformDdl) => string, draft: Draft): AccessStep {
  const ddl = platformDdlFor(dialect);
  if (!ddl) return { kind: 'unstage', key };
  return {
    kind: 'stage',
    change: { key, schema: '', warnings: [], transactional: true, sql: sql(ddl), ...draft },
  };
}

/** What a change will break is said before it is staged. */
export function needsConfirmation(step: AccessStep): step is Extract<AccessStep, { kind: 'stage' }> {
  return step.kind === 'stage' && step.change.warnings.length > 0;
}

/** A staged change must not hide behind "Show all". */
export function stagedFirst<Item>(items: readonly Item[], isStaged: (item: Item) => boolean): Item[] {
  return [...items].sort((a, b) => Number(isStaged(b)) - Number(isStaged(a)));
}

export interface UserRef {
  id: string;
  /** For the screen only: SQL and object names reach the query history, so they hold the id. */
  contact: string | undefined;
}

const userLabel = ({ id, contact }: UserRef) => contact ?? id;

const userChange = ({ id }: UserRef): Pick<Draft, 'objectKind' | 'name' | 'parent'> => ({
  objectKind: 'user',
  name: id,
  parent: 'auth.users',
});

export function stagedForUser(changes: StagedSchemaChange[], userId: string): StagedSchemaChange[] {
  return changes.filter((change) => change.objectKind === 'user' && change.name === userId);
}

export function confirmEmailStep(user: UserRef, ctx: ChangeContext): AccessStep {
  return stage(`user-email:${user.id}`, ctx, (ddl) => ddl.confirmEmail(user.id), {
    ...userChange(user),
    action: 'alter',
    title: ctx.t('platform.change.confirmEmail', { user: userLabel(user) }),
    warnings: [ctx.t('platform.warning.confirmEmail')],
  });
}

/** `null` bans without an end. */
export function banStep(
  user: UserRef & { banned: boolean },
  length: BanLength | null | 'lift',
  ctx: ChangeContext,
): AccessStep {
  const { t, format } = ctx;
  const key = `user-ban:${user.id}`;
  const label = userLabel(user);
  if (length === 'lift') {
    if (!user.banned) return { kind: 'unstage', key };
    return stage(key, ctx, (ddl) => ddl.unbanUser(user.id), {
      ...userChange(user),
      action: 'alter',
      title: t('platform.change.unban', { user: label }),
    });
  }
  const duration =
    length && format.number(length.amount, { style: 'unit', unit: length.unit, unitDisplay: 'long' });
  return stage(key, ctx, (ddl) => ddl.banUser(user.id, length), {
    ...userChange(user),
    action: 'alter',
    title: duration
      ? t('platform.change.ban', { user: label, duration })
      : t('platform.change.banForever', { user: label }),
    warnings: [t('platform.warning.token')],
  });
}

export function signOutStep(user: UserRef, ctx: ChangeContext): AccessStep {
  return stage(`user-sessions:${user.id}`, ctx, (ddl) => ddl.signOutUser(user.id), {
    ...userChange(user),
    action: 'alter',
    title: ctx.t('platform.change.signOut', { user: userLabel(user) }),
    warnings: [ctx.t('platform.warning.token')],
  });
}

/** Once the user is gone, any other change to it finds nothing and fails. */
export function deleteUserSteps(user: UserRef, staged: StagedSchemaChange[], ctx: ChangeContext): AccessStep[] {
  const { t } = ctx;
  return [
    ...stagedForUser(staged, user.id).map(({ key }): AccessStep => ({ kind: 'unstage', key })),
    stage(`user-delete:${user.id}`, ctx, (ddl) => ddl.deleteUser(user.id), {
      ...userChange(user),
      action: 'drop',
      title: t('platform.change.deleteUser', { user: userLabel(user) }),
      warnings: [t('platform.warning.deleteUser'), t('platform.warning.token')],
    }),
  ];
}

export function canConfirmUser(typed: string, user: UserRef): boolean {
  const text = typed.trim();
  return text !== '' && (text === user.id || text === user.contact);
}

const SIZE_UNITS = { B: 1, KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3 } as const;
export type SizeUnit = keyof typeof SIZE_UNITS;
export const SIZE_UNIT_NAMES = Object.keys(SIZE_UNITS) as SizeUnit[];

export interface BucketForm {
  name: string;
  isPublic: boolean;
  limited: boolean;
  size: string;
  unit: SizeUnit;
  types: string;
}

export function bucketFormOf(bucket?: Bucket): BucketForm {
  const limit = bucket?.sizeLimit ?? null;
  const unit = [...SIZE_UNIT_NAMES].reverse().find((name) => limit && limit % SIZE_UNITS[name] === 0) ?? 'B';
  return {
    name: bucket?.name ?? '',
    isPublic: bucket?.isPublic ?? false,
    limited: limit !== null,
    size: limit === null ? '50' : String(limit / SIZE_UNITS[unit]),
    unit: limit === null ? 'MB' : unit,
    types: bucket?.mimeTypes ?? '',
  };
}

const listOf = (types: string) =>
  types
    .split(',')
    .map((type) => type.trim())
    .filter(Boolean);

/** The characters the Storage API accepts in a bucket's name, besides letters, digits and spaces. */
export const BUCKET_NAME_SIGNS = "_ ! - . * ' ( ) & $ @ = ; : + , ?";
const BUCKET_NAME = /^[\w!\-.*'() &$@=;:+,?]{1,100}$/;
/** The Storage API keeps names that end like this for its Iceberg tables. */
const RESERVED_BUCKET_SUFFIX = '--table-s3';
const FILE_TYPE = /^[\w.+-]+\/(\*|[\w.+-]+)$/;

export interface BucketErrors {
  name?: 'nameMissing' | 'nameInvalid' | 'nameReserved' | 'nameTaken';
  size?: boolean;
  /** The ones that are none. */
  types?: string[];
}

/**
 * `bucket` is the one being edited, whose name is fixed; without it `taken` are the names in use.
 * `known` are the settings this project's buckets have. What the bucket already holds is not checked:
 * other tools accept more than this form does.
 */
export function readBucketForm(
  form: BucketForm,
  bucket: Bucket | undefined,
  taken: string[],
  known = { sizeLimit: true, mimeTypes: true },
): { name: string; settings?: BucketSettings; errors: BucketErrors } {
  const name = form.name.trim();
  const errors: BucketErrors = {};
  if (!bucket) {
    if (!name) errors.name = 'nameMissing';
    else if (!BUCKET_NAME.test(name)) errors.name = 'nameInvalid';
    else if (name.endsWith(RESERVED_BUCKET_SUFFIX)) errors.name = 'nameReserved';
    else if (taken.includes(name)) errors.name = 'nameTaken';
  }
  const size = form.limited ? Math.round(Number(form.size) * SIZE_UNITS[form.unit]) : null;
  if (known.sizeLimit && size !== null && size !== bucket?.sizeLimit && !(size >= 1 && Number.isSafeInteger(size))) errors.size = true;
  const types = listOf(form.types);
  const present = listOf(bucket?.mimeTypes ?? '');
  const wrong = types.filter((type) => !FILE_TYPE.test(type) && !present.includes(type));
  if (known.mimeTypes && wrong.length > 0) errors.types = wrong;
  if (Object.keys(errors).length > 0) return { name, errors };
  return {
    name,
    settings: {
      isPublic: form.isPublic,
      ...(known.sizeLimit && { sizeLimit: size }),
      ...(known.mimeTypes && { mimeTypes: types.length > 0 ? types : null }),
    },
    errors,
  };
}

const NEW_BUCKET = 'bucket-new:';

export function createBucketStep(name: string, settings: BucketSettings, ctx: ChangeContext): AccessStep {
  return stage(`${NEW_BUCKET}${name}`, ctx, (ddl) => ddl.createBucket(name, settings), {
    objectKind: 'bucket',
    action: 'add',
    name,
    parent: 'storage.buckets',
    title: ctx.t('platform.change.createBucket', { name }),
    warnings: settings.isPublic ? [ctx.t('platform.warning.publicBucket')] : [],
  });
}

export function createdBuckets(changes: StagedSchemaChange[]): StagedSchemaChange[] {
  return changes.filter((change) => change.key.startsWith(NEW_BUCKET));
}

export function bucketKey(id: string): string {
  return `bucket:${id}`;
}

export function updateBucketStep(bucket: Bucket, settings: BucketSettings, ctx: ChangeContext): AccessStep {
  const { isPublic, sizeLimit, mimeTypes } = settings;
  const types = (list: string[] | null) => (list ?? []).join();
  const changes: BucketSettings = {
    ...(isPublic !== undefined && bucket.isPublic !== undefined && isPublic !== bucket.isPublic && { isPublic }),
    ...(sizeLimit !== undefined && bucket.sizeLimit !== undefined && sizeLimit !== bucket.sizeLimit && { sizeLimit }),
    ...(mimeTypes !== undefined &&
      bucket.mimeTypes !== undefined &&
      types(mimeTypes) !== types(listOf(bucket.mimeTypes ?? '')) && { mimeTypes }),
  };
  if (Object.keys(changes).length === 0) return { kind: 'unstage', key: bucketKey(bucket.id) };
  return stage(bucketKey(bucket.id), ctx, (ddl) => ddl.updateBucket(bucket.id, changes), {
    objectKind: 'bucket',
    action: 'alter',
    name: bucket.name,
    parent: 'storage.buckets',
    title: ctx.t('platform.change.updateBucket', { name: bucket.name }),
    warnings: changes.isPublic ? [ctx.t('platform.warning.publicBucket')] : [],
  });
}

const fullName = ({ schema, name }: TableRef) => `${schema}.${name}`;
/** Names can hold dots, so joining them with one is ambiguous. */
const objectKey = (kind: string, ...names: string[]) => `${kind}:${JSON.stringify(names)}`;

export function invokerKey(view: TableRef): string {
  return objectKey('invoker', view.schema, view.name);
}

export function invokerStep(view: TableRef, ctx: ChangeContext): AccessStep {
  return stage(invokerKey(view), ctx, (ddl) => ddl.setSecurityInvoker(view), {
    objectKind: 'view',
    action: 'alter',
    schema: view.schema,
    name: view.name,
    title: ctx.t('platform.change.invoker', { name: fullName(view) }),
    warnings: [ctx.t('platform.warning.invoker')],
  });
}

export function revokeKey(relation: TableRef): string {
  return objectKey('revoke', relation.schema, relation.name);
}

export function revokeStep(relation: UnprotectedRow, ctx: ChangeContext): AccessStep {
  return stage(revokeKey(relation), ctx, (ddl) => ddl.revokeApiAccess(relation), {
    objectKind: relation.kind === 'materializedView' ? 'view' : 'table',
    action: 'alter',
    schema: relation.schema,
    name: relation.name,
    title: ctx.t('platform.change.revoke', { name: fullName(relation) }),
    warnings: [ctx.t('platform.warning.revoke')],
  });
}

export function searchPathKey(routine: RoutineRef): string {
  return objectKey('searchPath', routine.schema, routine.name, routine.arguments);
}

export function searchPathStep(routine: RoutineRef & { signature: string }, ctx: ChangeContext): AccessStep {
  return stage(searchPathKey(routine), ctx, (ddl) => ddl.emptySearchPath(routine), {
    objectKind: routine.isProcedure ? 'procedure' : 'function',
    action: 'alter',
    schema: routine.schema,
    name: `${routine.name}(${routine.arguments})`,
    title: ctx.t('platform.change.searchPath', { name: routine.signature }),
    warnings: [ctx.t('platform.warning.searchPath')],
  });
}

export function executeKey(routine: RoutineRef): string {
  return objectKey('execute', routine.schema, routine.name, routine.arguments);
}

export function revokeExecuteStep(routine: RoutineRef & { signature: string }, ctx: ChangeContext): AccessStep {
  return stage(executeKey(routine), ctx, (ddl) => ddl.revokeExecute(routine), {
    objectKind: routine.isProcedure ? 'procedure' : 'function',
    action: 'alter',
    schema: routine.schema,
    name: `${routine.name}(${routine.arguments})`,
    title: ctx.t('platform.change.revokeExecute', { name: routine.signature }),
    warnings: [ctx.t('platform.warning.revokeExecute')],
  });
}

const EXTENSIONS_SCHEMA = 'extensions';

/** The changes of this page are DO blocks in PL/pgSQL. */
export const REQUIRED_EXTENSION = 'plpgsql';

export function extensionKey(name: string): string {
  return `extension:${name}`;
}

/** `schema` of one that can be enabled is the only one its control file accepts. */
export function extensionStep(
  { name, schema }: { name: string; schema?: string },
  enable: boolean,
  ctx: ChangeContext,
): AccessStep {
  const { t } = ctx;
  return stage(
    extensionKey(name),
    ctx,
    (ddl) => (enable ? ddl.createExtension(name, schema ? undefined : EXTENSIONS_SCHEMA) : ddl.dropExtension(name)),
    {
      objectKind: 'extension',
      action: enable ? 'add' : 'drop',
      name,
      title: t(enable ? 'platform.change.enableExtension' : 'platform.change.disableExtension', { name }),
      warnings: enable ? [] : [t('platform.warning.disableExtension')],
    },
  );
}

/** Has the key of `extensionStep`, so that an extension is not both updated and dropped. */
export function extensionUpdateStep(
  { name, newVersion }: { name: string; newVersion: string },
  ctx: ChangeContext,
): AccessStep {
  return stage(extensionKey(name), ctx, (ddl) => ddl.updateExtension(name, newVersion), {
    objectKind: 'extension',
    action: 'alter',
    name,
    title: ctx.t('platform.change.updateExtension', { name, version: newVersion }),
  });
}

export interface RoleLimit {
  name: string;
  limitMs: Limit;
  /** The role has none of its own, so it gets `authenticator`'s. */
  inherited: boolean;
  /** `authenticator`'s limit, which the role gets without one of its own. */
  fallbackMs: Limit;
}

export function timeoutKey(role: string): string {
  return `timeout:${role}`;
}

/** `null` takes the role's own limit away. */
export function timeoutStep(role: RoleLimit, limitMs: number | null, ctx: ChangeContext): AccessStep {
  const { t, format } = ctx;
  const key = timeoutKey(role.name);
  if (limitMs === (role.inherited ? null : role.limitMs)) return { kind: 'unstage', key };
  const names = { role: role.name };
  const runsFor = limitMs ?? role.fallbackMs;
  return stage(key, ctx, (ddl) => ddl.setStatementTimeout(role.name, limitMs), {
    objectKind: 'role',
    action: 'alter',
    name: role.name,
    title:
      limitMs === null
        ? t('platform.change.resetLimit', names)
        : limitMs === 0
          ? t('platform.change.removeLimit', names)
          : t('platform.change.setLimit', { ...names, duration: exactDuration(limitMs, format) }),
    warnings:
      runsFor === undefined
        ? [t('platform.warning.serverLimit', names)]
        : runsFor === 'unreadable'
          ? [t('platform.warning.unreadableLimit', names)]
          : runsFor === 0
            ? [t('platform.warning.noLimit', names)]
            : [],
  });
}

const TIME_UNITS = { second: 1000, minute: 60_000 } as const;

export interface LimitForm {
  mode: 'own' | 'none' | 'inherit';
  length: string;
  unit: keyof typeof TIME_UNITS;
}

export function limitForm({ limitMs, inherited }: RoleLimit): LimitForm {
  const readable = limitMs !== 'unreadable';
  const shown = (readable && limitMs) || 8000;
  const unit = shown % TIME_UNITS.minute === 0 ? 'minute' : 'second';
  return {
    mode: inherited ? 'inherit' : limitMs === 0 ? 'none' : 'own',
    length: readable || inherited ? String(shown / TIME_UNITS[unit]) : '',
    unit,
  };
}

/** What `timeoutStep` takes; `undefined` when the length is not usable. */
export function readLimitForm({ mode, length, unit }: LimitForm): number | null | undefined {
  if (mode !== 'own') return mode === 'none' ? 0 : null;
  const ms = Math.round(Number(length) * TIME_UNITS[unit]);
  return ms >= 1 && ms <= LONGEST_LIMIT ? ms : undefined;
}

export function jobKey(id: string): string {
  return `job:${id}`;
}

export function jobStep(job: { id: string; name?: string; active: boolean }, ctx: ChangeContext): AccessStep {
  return stage(jobKey(job.id), ctx, (ddl) => ddl.setJobActive(job.id, !job.active), {
    objectKind: 'job',
    action: 'alter',
    name: job.id,
    parent: 'cron.job',
    title: ctx.t(job.active ? 'platform.change.pauseJob' : 'platform.change.resumeJob', { name: job.name ?? job.id }),
  });
}

/** From the rows of `cancelQuery`, which finds none once the query has ended. */
export function stopOutcome(rows: Record<string, unknown>[]): 'done' | 'gone' | 'refused' {
  if (rows.length === 0) return 'gone';
  return rows[0].stopped === true ? 'done' : 'refused';
}

/** A change that found nothing to change raises a message of the app's own; the server's others stay. */
export function localizeApplyError(message: string, t: T): string {
  for (const what of Object.keys(UNTOUCHED) as (keyof typeof UNTOUCHED)[]) {
    const [before, after] = UNTOUCHED[what].split('{id}');
    const start = message.indexOf(before);
    const end = message.lastIndexOf(after);
    if (start < 0 || end < start + before.length) continue;
    const id = message.slice(start + before.length, end);
    return message.slice(0, start) + t(`platform.untouched.${what}`, { id }) + message.slice(end + after.length);
  }
  return message;
}
