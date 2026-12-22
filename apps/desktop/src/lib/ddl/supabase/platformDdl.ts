import { DIALECTS } from '@db/database';
import { qualifyTable, type TableRef } from '../../schemaChange';
import { dollarQuote } from '../postgres/routineDdl';
import type { BanLength, BucketSettings, RoutineRef } from '../types';

const { quoteIdent, quoteLiteral } = DIALECTS.PostgreSQL;
const qualify = (table: TableRef) => qualifyTable(table.schema, table.name, quoteIdent);

/** What the server answers when a change finds nothing to change. The app translates these. */
export const UNTOUCHED = {
  user: 'Nothing was changed: this role sees no user with the id {id}.',
  sessions: 'Nothing was changed: this role sees no session of the user {id}.',
  bucket: 'Nothing was changed: this role sees no bucket with the id {id}.',
  job: 'Nothing was changed: this role sees no job with the id {id} that it can change.',
  access: 'Nothing was changed: the anon or authenticated role could still read or change {id}.',
  execute: 'Nothing was changed: the anon or authenticated role could still run {id}.',
  executeNone: 'Nothing was changed: neither anon nor authenticated could run {id}.',
  function: 'Nothing was changed: the function {id} was not found.',
  extensionSame: 'Nothing was changed: the extension {id} is already installed.',
  extensionOther: 'Nothing was changed: the update did not lead to {id}.',
} as const;

/**
 * An UPDATE or DELETE that finds no row succeeds, and would look applied: the row is gone, or row
 * security hides it. Raising an error stops the script instead, and undoes the changes that run in
 * the same transaction.
 */
function orFail(statement: string, failed: string, what: keyof typeof UNTOUCHED, id: string): string {
  return block([statement, failIf(failed, what, id)]);
}

function failIf(condition: string, what: keyof typeof UNTOUCHED, id: string): string {
  const message = quoteLiteral(UNTOUCHED[what].replace('{id}', () => id));
  return `IF ${condition} THEN
    RAISE EXCEPTION USING MESSAGE = ${message};
  END IF;`;
}

function block(steps: string[]): string {
  return `DO ${dollarQuote(`\nBEGIN\n  ${steps.join('\n  ')}\nEND\n`, 'change')};`;
}

const updateUser = (id: string, change: string) =>
  orFail(`UPDATE auth.users SET ${change} WHERE id = ${quoteLiteral(id)};`, 'NOT FOUND', 'user', id);

/** Keeps the date of a user who confirmed in the meantime. */
export function confirmEmail(userId: string): string {
  return updateUser(userId, 'email_confirmed_at = COALESCE(email_confirmed_at, now())');
}

/** Supabase Auth cannot read `infinity`, so a ban without an end is one of 100 years. */
export function banUser(userId: string, length: BanLength | null): string {
  const interval = length ? `${length.amount} ${length.unit}s` : '100 years';
  return updateUser(userId, `banned_until = now() + interval ${quoteLiteral(interval)}`);
}

export function unbanUser(userId: string): string {
  return updateUser(userId, 'banned_until = NULL');
}

export function signOutUser(userId: string): string {
  const id = quoteLiteral(userId);
  return orFail(`DELETE FROM auth.sessions WHERE user_id = ${id};`, 'NOT FOUND', 'sessions', userId);
}

export function deleteUser(userId: string): string {
  return orFail(`DELETE FROM auth.users WHERE id = ${quoteLiteral(userId)};`, 'NOT FOUND', 'user', userId);
}

const BUCKET_COLUMNS = {
  isPublic: 'public',
  sizeLimit: 'file_size_limit',
  mimeTypes: 'allowed_mime_types',
} as const satisfies Record<keyof BucketSettings, string>;

function bucketValues(settings: BucketSettings): [column: string, value: string][] {
  const { isPublic, sizeLimit, mimeTypes } = settings;
  const types = mimeTypes && `ARRAY[${mimeTypes.map((type) => quoteLiteral(type)).join(', ')}]::text[]`;
  const values = {
    isPublic: isPublic === undefined ? undefined : String(isPublic),
    sizeLimit: sizeLimit === undefined ? undefined : String(sizeLimit ?? 'NULL'),
    mimeTypes: mimeTypes === undefined ? undefined : (types ?? 'NULL'),
  };
  return (Object.keys(BUCKET_COLUMNS) as (keyof BucketSettings)[]).flatMap((key) => {
    const value = values[key];
    return value === undefined ? [] : [[BUCKET_COLUMNS[key], value] as [string, string]];
  });
}

/** Supabase's own tools give a bucket its name as its id. */
export function createBucket(name: string, settings: BucketSettings): string {
  const id = quoteLiteral(name);
  const values: [string, string][] = [['id', id], ['name', id], ...bucketValues(settings)];
  const columns = values.map(([column]) => column).join(', ');
  return `INSERT INTO storage.buckets (${columns}) VALUES (${values.map(([, value]) => value).join(', ')});`;
}

export function updateBucket(id: string, changes: BucketSettings): string {
  const set = bucketValues(changes).map((pair) => pair.join(' = ')).join(', ');
  return orFail(`UPDATE storage.buckets SET ${set} WHERE id = ${quoteLiteral(id)};`, 'NOT FOUND', 'bucket', id);
}

export function setSecurityInvoker(view: TableRef): string {
  return `ALTER VIEW ${qualify(view)} SET (security_invoker = true);`;
}

/**
 * The right can come from a grant to everyone, or through another role. REVOKE only warns when it takes nothing away, as with
 * a grant made by another role, so the result is checked.
 */
export function revokeApiAccess(table: TableRef): string {
  const name = qualify(table);
  return orFail(
    `REVOKE ALL ON ${name} FROM PUBLIC, anon, authenticated;`,
    ['anon', 'authenticated']
      .flatMap((role) => [
        `has_any_column_privilege('${role}', ${quoteLiteral(name)}, 'SELECT, INSERT, UPDATE')`,
        `has_table_privilege('${role}', ${quoteLiteral(name)}, 'DELETE')`,
      ])
      .join('\n    OR '),
    'access',
    `${table.schema}.${table.name}`,
  );
}

const statementTarget = (routine: RoutineRef) =>
  `${routine.isProcedure ? 'PROCEDURE' : 'FUNCTION'} ${qualify(routine)}(${routine.argumentTypes})`;

export function emptySearchPath(routine: RoutineRef): string {
  return `ALTER ${statementTarget(routine)} SET search_path = '';`;
}

/** Checked like `revokeApiAccess`. */
export function revokeExecute(routine: RoutineRef): string {
  // These functions take no argument modes.
  const named = quoteLiteral(`${qualify(routine)}(${routine.inputTypes})`);
  const id = `${routine.schema}.${routine.name}(${routine.arguments})`;
  const canRun = ['anon', 'authenticated']
    .map((role) => `has_function_privilege('${role}', ${named}, 'EXECUTE')`)
    .join('\n    OR ');
  return block([
    failIf(`to_regprocedure(${named}) IS NULL`, 'function', id),
    failIf(`NOT (${canRun})`, 'executeNone', id),
    `REVOKE EXECUTE ON ${statementTarget(routine)} FROM PUBLIC, anon, authenticated;`,
    failIf(canRun, 'execute', id),
  ]);
}

/** Without a schema the extension goes where its control file says. */
export function createExtension(name: string, schema?: string): string {
  return `CREATE EXTENSION ${quoteIdent(name)}${schema ? ` SCHEMA ${quoteIdent(schema)}` : ''};`;
}

export function dropExtension(name: string): string {
  return `DROP EXTENSION ${quoteIdent(name)};`;
}

/** The server only gives a notice when the extension is already at the version. */
export function updateExtension(name: string, version: string): string {
  const installed = `EXISTS (
    SELECT 1 FROM pg_extension WHERE extname = ${quoteLiteral(name)} AND extversion = ${quoteLiteral(version)})`;
  const id = `${name} ${version}`;
  return block([
    failIf(installed, 'extensionSame', id),
    `ALTER EXTENSION ${quoteIdent(name)} UPDATE TO ${quoteLiteral(version)};`,
    failIf(`NOT ${installed}`, 'extensionOther', id),
  ]);
}

/**
 * `null` gives the role no limit of its own, and 0 is no limit. PostgREST ignores `IN DATABASE` for
 * these roles, and reads their settings again when it is told to.
 */
export function setStatementTimeout(role: string, ms: number | null): string {
  const value = ms !== null && (ms === 0 ? '0' : ms % 1000 === 0 ? `${ms / 1000}s` : `${ms}ms`);
  const change = value ? `SET statement_timeout = ${quoteLiteral(value)}` : 'RESET statement_timeout';
  return `ALTER ROLE ${quoteIdent(role)} ${change};\nNOTIFY pgrst, 'reload config';`;
}

export function setJobActive(jobId: string, active: boolean): string {
  const id = quoteLiteral(jobId);
  return orFail(
    `PERFORM cron.alter_job(job_id := ${id}, active := ${active});`,
    `NOT EXISTS (SELECT 1 FROM cron.job WHERE jobid = ${id} AND active = ${active})`,
    'job',
    jobId,
  );
}

/** By its start time too, as the connection may be running another query by now. */
export function cancelQuery(pid: number, startedAt: string): string {
  return [
    'SELECT pg_cancel_backend(pid) AS stopped FROM pg_stat_activity',
    `WHERE pid = ${Math.trunc(pid)} AND state = 'active'`,
    `  AND date_trunc('second', query_start) = ${quoteLiteral(startedAt)};`,
  ].join('\n');
}
