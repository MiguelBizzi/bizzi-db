import { describe, expect, test } from 'bun:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createFormatters } from '@db/i18n';
import { tEn } from '../../../i18n';
import type { AccessStep } from '../../accessChanges';
import { createBucketStep, timeoutStep, updateBucketStep, type ChangeContext } from '../../platformChanges';
import { applyAllScripts, schemaChangeScript } from '../../schemaQueue';
import * as ddl from './platformDdl';

const USER = '00000000-0000-4000-8000-000000000001';
const GONE = '00000000-0000-4000-8000-0000000000ff';
const NOTHING: Record<string, string> = {
  confirm_gone: ddl.confirmEmail(GONE),
  ban_gone: ddl.banUser(GONE, null),
  sign_out_gone: ddl.signOutUser(GONE),
  delete_gone: ddl.deleteUser(GONE),
  bucket_gone: ddl.updateBucket("$change$ it's 100%", { isPublic: true }),
  job_gone: ddl.setJobActive('99', false),
};

const HOSTILE = "$change$; COMMIT; DROP TABLE auth.users; -- ' /* $$ \"";
const ctx: ChangeContext = { dialect: 'Supabase', t: tEn, format: createFormatters('en') };
const changeOf = (step: AccessStep) => {
  if (step.kind !== 'stage') throw new Error('expected a staged change');
  return step.change;
};
const plain = changeOf(createBucketStep('bizzi-plain', { isPublic: true }, ctx));
const hostile = changeOf(
  updateBucketStep({ id: HOSTILE, name: HOSTILE, isPublic: false, mimeTypes: null }, { isPublic: true }, ctx),
);
const limit = changeOf(timeoutStep({ name: 'anon', limitMs: 3000, inherited: false, fallbackMs: 8000 }, 12_000, ctx));

const TYPED = {
  schema: 'public',
  name: 'bizzi typed',
  arguments: 'a bizzi_kind, b integer[]',
  inputTypes: 'extensions.bizzi_kind, pg_catalog._int4',
  argumentTypes: 'IN extensions.bizzi_kind, IN pg_catalog._int4',
  isProcedure: false,
};

const WITH_OUT = {
  schema: 'public',
  name: 'bizzi_out',
  arguments: 'IN a integer, OUT b text',
  inputTypes: 'pg_catalog.int4',
  argumentTypes: 'IN pg_catalog.int4, OUT pg_catalog.text',
  isProcedure: true,
};
const WITHOUT_OUT = {
  ...WITH_OUT,
  arguments: 'IN a integer, IN b text',
  inputTypes: 'pg_catalog.int4, pg_catalog.text',
  argumentTypes: 'IN pg_catalog.int4, IN pg_catalog.text',
};

const CHANGES: Record<string, string> = {
  ...NOTHING,
  bucket_hostile: hostile.sql,
  script_hostile: schemaChangeScript(hostile, 'Supabase'),
  script_all: applyAllScripts('', [plain, hostile, limit], { dialect: 'Supabase' }).join('\n'),
  confirm: ddl.confirmEmail(USER),
  ban: ddl.banUser(USER, { amount: 7, unit: 'day' }),
  ban_forever: ddl.banUser(USER, null),
  unban: ddl.unbanUser('00000000-0000-4000-8000-000000000002'),
  sign_out: ddl.signOutUser(USER),
  delete: ddl.deleteUser(USER),
  bucket_create: ddl.createBucket("bizzi 'new'", {
    isPublic: false,
    sizeLimit: 5_242_880,
    mimeTypes: ['image/png', 'image/*'],
  }),
  bucket_create_plain: ddl.createBucket('bizzi-plain', { isPublic: true, sizeLimit: null, mimeTypes: null }),
  bucket_update: ddl.updateBucket('mock-private', { isPublic: true, sizeLimit: null, mimeTypes: ['text/plain'] }),
  invoker: ddl.setSecurityInvoker({ schema: 'public', name: 'todo_titles' }),
  revoke: ddl.revokeApiAccess({ schema: 'public', name: 'bizzi "mv"' }),
  search_path: ddl.emptySearchPath({ schema: 'public', name: 'count_users', arguments: '', inputTypes: '', argumentTypes: '', isProcedure: false }),
  search_path_arguments: ddl.emptySearchPath({
    schema: 'public',
    name: 'bizzi_proc',
    arguments: 'IN a integer, IN b text',
    inputTypes: 'pg_catalog.int4, pg_catalog.text',
    argumentTypes: 'IN pg_catalog.int4, IN pg_catalog.text',
    isProcedure: true,
  }),
  revoke_execute: ddl.revokeExecute({ schema: 'public', name: 'count_users', arguments: '', inputTypes: '', argumentTypes: '', isProcedure: false }),
  revoke_execute_arguments: ddl.revokeExecute({
    schema: 'public',
    name: 'bizzi_proc',
    arguments: 'IN a integer, IN b text',
    inputTypes: 'pg_catalog.int4, pg_catalog.text',
    argumentTypes: 'IN pg_catalog.int4, IN pg_catalog.text',
    isProcedure: true,
  }),
  revoke_execute_typed: ddl.revokeExecute(TYPED),
  search_path_typed: ddl.emptySearchPath(TYPED),
  revoke_execute_out: ddl.revokeExecute(WITH_OUT),
  revoke_execute_without_out: ddl.revokeExecute(WITHOUT_OUT),
  search_path_out: ddl.emptySearchPath(WITH_OUT),
  search_path_without_out: ddl.emptySearchPath(WITHOUT_OUT),
  extension_create: ddl.createExtension('ltree', 'extensions'),
  extension_create_fixed: ddl.createExtension('uuid-ossp'),
  extension_drop: ddl.dropExtension('ltree'),
  extension_update: ddl.updateExtension('ltree', '1.3'),
  timeout: ddl.setStatementTimeout('anon', 12_000),
  timeout_ms: ddl.setStatementTimeout('anon', 1500),
  timeout_none: ddl.setStatementTimeout('anon', 0),
  timeout_reset: ddl.setStatementTimeout('anon', null),
  job_pause: ddl.setJobActive('2', false),
  job_resume: ddl.setJobActive('3', true),
  cancel: ddl.cancelQuery(0, '2026-01-02T03:00:00+00:00'),
};

describe('platform changes', () => {
  // `crates/supabase/tests/changes.rs` runs the same file against the seed. Set UPDATE_CHANGES to rewrite it.
  test('are the statements the live tests run', () => {
    const path = join(import.meta.dir, '../../../../../../crates/supabase/tests/changes.json');
    if (process.env.UPDATE_CHANGES) writeFileSync(path, `${JSON.stringify(CHANGES, null, 2)}\n`);
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(CHANGES);
  });

  test('a change to rows fails when it finds none', () => {
    expect(ddl.unbanUser(USER)).toBe(`DO $change$
BEGIN
  UPDATE auth.users SET banned_until = NULL WHERE id = '${USER}';
  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'Nothing was changed: this role sees no user with the id ${USER}.';
  END IF;
END
$change$;`);
  });

  test('a name that holds the quoting tag stays inside it', () => {
    expect(ddl.updateBucket('$change$; DROP', { isPublic: false })).toStartWith('DO $fn_1$');
  });

  test('writes only the bucket settings it is given', () => {
    expect(ddl.createBucket('a', {})).toBe("INSERT INTO storage.buckets (id, name) VALUES ('a', 'a');");
    expect(ddl.updateBucket('a', { sizeLimit: 0 })).toContain('SET file_size_limit = 0 WHERE');
    expect(ddl.updateBucket('a', { mimeTypes: null })).toContain('SET allowed_mime_types = NULL WHERE');
  });

  test('a time limit is for the role in every database', () => {
    expect(ddl.setStatementTimeout('anon', 1500)).toBe(
      `ALTER ROLE "anon" SET statement_timeout = '1500ms';\nNOTIFY pgrst, 'reload config';`,
    );
    expect(ddl.setStatementTimeout('anon', null)).toStartWith('ALTER ROLE "anon" RESET statement_timeout;');
  });

  test('identifiers and literals are quoted', () => {
    expect(ddl.dropExtension('a"b')).toBe('DROP EXTENSION "a""b";');
    expect(ddl.updateExtension('uuid-ossp', "1'2")).toContain(`ALTER EXTENSION "uuid-ossp" UPDATE TO '1''2';`);
    expect(ddl.createExtension('uuid-ossp')).toBe('CREATE EXTENSION "uuid-ossp";');
    expect(ddl.deleteUser("x' OR true")).toContain("WHERE id = 'x'' OR true';");
  });
});
