import { describe, expect, test } from 'bun:test';
import { createFormatters } from '@db/i18n';
import { tEn, translatorFor } from '../i18n';
import type { AccessStep } from './accessChanges';
import type { Bucket } from './platformOverview';
import {
  bucketFormOf,
  canConfirmUser,
  confirmEmailStep,
  createBucketStep,
  createdBuckets,
  banStep,
  deleteUserSteps,
  extensionStep,
  extensionUpdateStep,
  invokerStep,
  jobStep,
  limitForm,
  localizeApplyError,
  needsConfirmation,
  readBucketForm,
  readLimitForm,
  revokeExecuteStep,
  revokeStep,
  searchPathStep,
  signOutStep,
  stagedFirst,
  stagedForUser,
  stopOutcome,
  timeoutStep,
  updateBucketStep,
  type ChangeContext,
  type RoleLimit,
} from './platformChanges';

const ctx: ChangeContext = { dialect: 'Supabase', t: tEn, format: createFormatters('en') };
const user = { id: 'u-1', contact: 'ana@example.com', banned: false };

function changeOf(step: AccessStep) {
  if (step.kind !== 'stage') throw new Error('expected a staged change');
  return step.change;
}

describe('user changes', () => {
  const steps = [
    confirmEmailStep(user, ctx),
    banStep(user, { amount: 7, unit: 'day' }, ctx),
    signOutStep(user, ctx),
    ...deleteUserSteps(user, [], ctx),
  ];

  test('the email is in the title only, as everything else can reach the history', () => {
    for (const step of steps) {
      const { title, ...rest } = changeOf(step);
      expect(title).toContain('ana@example.com');
      expect(JSON.stringify(rest)).not.toContain('ana@example.com');
      expect(rest).toMatchObject({ objectKind: 'user', parent: 'auth.users', name: 'u-1', transactional: true });
      expect(rest.sql).toContain("= 'u-1'");
    }
  });

  test('a ban, a sign-out and a deletion say that issued tokens still work', () => {
    const warned = steps.map((step) => changeOf(step).warnings.some((text) => text.includes('token')));
    expect(warned).toEqual([false, true, true, true]);
    expect(changeOf(steps[3]).warnings[0]).toContain('cascade');
  });

  test('confirming an email says that nobody proved it', () => {
    expect(changeOf(steps[0]).warnings).toEqual([expect.stringContaining('without its owner proving it')]);
  });

  test('a ban says for how long', () => {
    expect(changeOf(banStep(user, { amount: 1, unit: 'hour' }, ctx)).title).toBe('Ban ana@example.com for 1 hour');
    expect(changeOf(banStep(user, null, ctx)).title).toBe('Ban ana@example.com until you lift it');
  });

  test('lifting a ban that does not exist withdraws the staged one', () => {
    const banned = changeOf(banStep(user, null, ctx));
    expect(banStep(user, 'lift', ctx)).toEqual({ kind: 'unstage', key: banned.key });
    const lifted = changeOf(banStep({ ...user, banned: true }, 'lift', ctx));
    expect(lifted.key).toBe(banned.key);
    expect(lifted.warnings).toEqual([]);
  });

  test('a deletion replaces the other changes to that user', () => {
    const others = [confirmEmailStep(user, ctx), signOutStep(user, ctx), signOutStep({ ...user, id: 'u-10' }, ctx)];
    const staged = others.map(changeOf);
    const [first, second, last] = deleteUserSteps(user, staged, ctx);
    expect([first, second]).toEqual(staged.slice(0, 2).map(({ key }) => ({ kind: 'unstage', key })));
    expect(changeOf(last).action).toBe('drop');
    expect(stagedForUser(staged, 'u-1')).toEqual(staged.slice(0, 2));
  });

  test('a deletion is confirmed by the email or the id', () => {
    expect(canConfirmUser(' ana@example.com ', user)).toBe(true);
    expect(canConfirmUser('u-1', user)).toBe(true);
    expect(canConfirmUser('ana', user)).toBe(false);
    expect(canConfirmUser('', { id: 'u-1', contact: undefined })).toBe(false);
  });
});

describe('bucket changes', () => {
  const bucket: Bucket = { id: 'b', name: 'photos', isPublic: false, sizeLimit: 5_242_880, mimeTypes: 'image/png, image/*' };
  const read = (form: Partial<ReturnType<typeof bucketFormOf>>, from?: Bucket, taken: string[] = []) =>
    readBucketForm({ ...bucketFormOf(from), ...form }, from, taken);

  test('a bucket opens with its own settings, in the largest unit that is exact', () => {
    expect(bucketFormOf(bucket)).toEqual({
      name: 'photos',
      isPublic: false,
      limited: true,
      size: '5',
      unit: 'MB',
      types: 'image/png, image/*',
    });
    expect(bucketFormOf({ ...bucket, sizeLimit: 1500, mimeTypes: null })).toMatchObject({ size: '1500', unit: 'B', types: '' });
    expect(bucketFormOf({ ...bucket, sizeLimit: null })).toMatchObject({ limited: false });
  });

  test('saving what is there withdraws the change', () => {
    const same = read({}, bucket).settings!;
    expect(updateBucketStep(bucket, same, ctx)).toEqual({ kind: 'unstage', key: 'bucket:b' });
    const none = { ...bucket, mimeTypes: '' };
    expect(updateBucketStep(none, read({}, none).settings!, ctx).kind).toBe('unstage');
  });

  test('only what changed is written, and going public is warned about', () => {
    const change = changeOf(updateBucketStep(bucket, read({ isPublic: true }, bucket).settings!, ctx));
    expect(change.sql).toContain("SET public = true WHERE id = 'b'");
    expect(change.warnings).toHaveLength(1);
    const types = changeOf(updateBucketStep(bucket, read({ types: '', limited: false }, bucket).settings!, ctx));
    expect(types.sql).toContain('SET file_size_limit = NULL, allowed_mime_types = NULL WHERE');
    expect(types.warnings).toEqual([]);
  });

  test('settings the user did not touch are not checked', () => {
    const odd: Bucket = {
      id: 'b',
      name: 'b',
      isPublic: true,
      sizeLimit: 0,
      mimeTypes: '*/*, text/plain; charset=utf-8',
    };
    const closed = read({ isPublic: false }, odd);
    expect(closed.errors).toEqual({});
    expect(changeOf(updateBucketStep(odd, closed.settings!, ctx)).sql).toContain("SET public = false WHERE id = 'b'");
    const added = read({ types: `${odd.mimeTypes}, image/png` }, odd);
    expect(added.settings?.mimeTypes).toEqual(['*/*', 'text/plain; charset=utf-8', 'image/png']);
    expect(read({ types: `${odd.mimeTypes}, png` }, odd).errors).toEqual({ types: ['png'] });
    expect(read({ size: '0' }, bucket).errors).toEqual({ size: true });
    expect(read({ size: '0', unit: 'KB' }, odd).errors).toEqual({});
  });

  test('a setting the project does not have is neither compared nor written', () => {
    const old: Bucket = { id: 'b', name: 'b' };
    expect(updateBucketStep(old, read({}, old).settings!, ctx).kind).toBe('unstage');
    const { settings } = readBucketForm({ ...bucketFormOf(), name: 'a' }, undefined, [], { sizeLimit: false, mimeTypes: false });
    expect(changeOf(createBucketStep('a', settings!, ctx)).sql).toBe(
      "INSERT INTO storage.buckets (id, name, public) VALUES ('a', 'a', false);",
    );
  });

  test('a new bucket is listed until it is applied', () => {
    const { name, settings } = read({ name: ' photos ', types: 'image/png,  image/*', limited: true, size: '1.5', unit: 'KB' });
    expect(name).toBe('photos');
    expect(settings).toEqual({ isPublic: false, sizeLimit: 1536, mimeTypes: ['image/png', 'image/*'] });
    const change = changeOf(createBucketStep(name, settings!, ctx));
    expect(change).toMatchObject({ key: 'bucket-new:photos', action: 'add', name: 'photos' });
    expect(createdBuckets([change, changeOf(updateBucketStep(bucket, { isPublic: true }, ctx))])).toEqual([change]);
  });

  test('says what is wrong with a form', () => {
    expect(read({ name: ' ' }).errors.name).toBe('nameMissing');
    expect(read({ name: 'a/b' }).errors.name).toBe('nameInvalid');
    expect(read({ name: 'é' }).errors.name).toBe('nameInvalid');
    expect(read({ name: 'a'.repeat(101) }).errors.name).toBe('nameInvalid');
    expect(read({ name: 'photos--table-s3' }).errors.name).toBe('nameReserved');
    expect(read({ name: '--table-s3-photos' }).errors).toEqual({});
    expect(read({}, { ...bucket, name: 'old--table-s3' }).errors).toEqual({});
    expect(read({ name: 'photos' }, undefined, ['photos']).errors.name).toBe('nameTaken');
    expect(read({ name: 'a', limited: true, size: '0' }).errors.size).toBe(true);
    expect(read({ name: 'a', limited: true, size: '' }).errors.size).toBe(true);
    expect(read({ name: 'a', types: 'image/png, png, .jpg' }).errors.types).toEqual(['png', '.jpg']);
    expect(read({ name: 'a/b' }).settings).toBeUndefined();
    expect(read({}, { ...bucket, name: 'old/name' }).errors).toEqual({});
  });
});

describe('security changes', () => {
  test('each names its object and says what it breaks', () => {
    const view = { schema: 'public', name: 'titles' };
    expect(changeOf(invokerStep(view, ctx))).toMatchObject({ objectKind: 'view', name: 'titles', warnings: [expect.any(String)] });
    const revoked = (kind: 'materializedView' | 'foreignTable') => changeOf(revokeStep({ ...view, kind }, ctx));
    expect(revoked('materializedView').objectKind).toBe('view');
    expect(revoked('foreignTable').objectKind).toBe('table');
    const routine = { ...view, arguments: 'a int', inputTypes: '', argumentTypes: '', signature: 'public.titles(a int)', isProcedure: true };
    const revokedRun = changeOf(revokeExecuteStep(routine, ctx));
    expect(revokedRun).toMatchObject({ key: 'execute:["public","titles","a int"]', objectKind: 'procedure', action: 'alter' });
    expect(revokedRun.warnings.join()).toContain('error');
    expect(revokedRun.key).not.toBe(changeOf(searchPathStep(routine, ctx)).key);
    expect(changeOf(searchPathStep(routine, ctx))).toMatchObject({
      key: 'searchPath:["public","titles","a int"]',
      objectKind: 'procedure',
      warnings: [expect.stringContaining('stop resolving')],
    });
  });

  test('names that join to the same text have different keys', () => {
    const [one, other] = [{ schema: 'a.b', name: 'c' }, { schema: 'a', name: 'b.c' }];
    const keysOf = (ref: typeof one) => {
      const routine = { ...ref, arguments: '', inputTypes: '', argumentTypes: '', signature: 'a.b.c()', isProcedure: false };
      return [
        invokerStep(ref, ctx),
        revokeStep({ ...ref, kind: 'materializedView' }, ctx),
        searchPathStep(routine, ctx),
        revokeExecuteStep(routine, ctx),
      ].map((step) => changeOf(step).key);
    };
    expect(new Set([...keysOf(one), ...keysOf(other)]).size).toBe(8);
  });

  test('taking the PUBLIC grant away can reach service_role', () => {
    const routine = { schema: 'public', name: 'f', arguments: '', inputTypes: '', argumentTypes: '', signature: 'public.f()', isProcedure: false };
    for (const step of [revokeStep({ ...routine, kind: 'materializedView' }, ctx), revokeExecuteStep(routine, ctx)]) {
      expect(changeOf(step).warnings).toEqual([expect.stringContaining('service_role')]);
    }
  });
});

describe('extensionStep', () => {
  test('goes to the extensions schema unless its control file names one', () => {
    expect(changeOf(extensionStep({ name: 'vector' }, true, ctx)).sql).toBe('CREATE EXTENSION "vector" SCHEMA "extensions";');
    expect(changeOf(extensionStep({ name: 'pg_cron', schema: 'pg_catalog' }, true, ctx)).sql).toBe('CREATE EXTENSION "pg_cron";');
  });

  test('disabling says that its objects go', () => {
    const change = changeOf(extensionStep({ name: 'vector', schema: 'extensions' }, false, ctx));
    expect(change).toMatchObject({ key: 'extension:vector', action: 'drop', sql: 'DROP EXTENSION "vector";' });
    expect(change.warnings).toEqual([expect.stringContaining('by name')]);
  });
});

describe('time limits', () => {
  const role = { name: 'anon', limitMs: 3000, inherited: false, fallbackMs: 8000 };

  test('asking for the current limit withdraws the change', () => {
    expect(timeoutStep(role, 3000, ctx)).toEqual({ kind: 'unstage', key: 'timeout:anon' });
    const inherits = { ...role, limitMs: 8000, inherited: true };
    expect(timeoutStep(inherits, null, ctx).kind).toBe('unstage');
    expect(timeoutStep(inherits, 8000, ctx).kind).toBe('stage');
  });

  test('only removing the limit is warned about', () => {
    expect(changeOf(timeoutStep(role, 0, ctx)).warnings).toEqual([expect.stringContaining('anon can then run without end')]);
    expect(changeOf(timeoutStep(role, 60_000, ctx))).toMatchObject({ title: 'Limit statements of anon to 1 min', warnings: [] });
    expect(changeOf(timeoutStep(role, null, ctx)).title).toBe('Use the limit of authenticator for anon');
  });

  test('falling back to a role without a limit is warned about', () => {
    const warnings = (fallbackMs: RoleLimit['fallbackMs']) => changeOf(timeoutStep({ ...role, fallbackMs }, null, ctx)).warnings;
    expect(warnings(8000)).toEqual([]);
    expect(warnings(0)).toEqual([expect.stringContaining('anon can then run without end')]);
    expect(warnings(undefined)).toEqual([expect.stringContaining('authenticator has no limit')]);
    expect(warnings('unreadable')).toEqual([expect.stringContaining('cannot read')]);
  });

  test('a title has the limit that will be set, not a rounded one', () => {
    const title = (ms: number) => changeOf(timeoutStep(role, ms, ctx)).title;
    expect(title(61_000)).toBe('Limit statements of anon to 61 sec');
    expect(title(5_401_000)).toBe('Limit statements of anon to 5,401 sec');
    expect(title(1234)).toBe('Limit statements of anon to 1,234 ms');
    expect(title(7_200_000)).toBe('Limit statements of anon to 2 hr');
  });

  test('the form opens with the current limit and reads back in milliseconds', () => {
    expect(limitForm(role)).toEqual({ mode: 'own', length: '3', unit: 'second' });
    expect(limitForm({ ...role, limitMs: 120_000 })).toEqual({ mode: 'own', length: '2', unit: 'minute' });
    expect(limitForm({ ...role, limitMs: 0 })).toMatchObject({ mode: 'none' });
    expect(limitForm({ ...role, limitMs: 'unreadable' })).toEqual({ mode: 'own', length: '', unit: 'second' });
    expect(limitForm({ ...role, inherited: true })).toMatchObject({ mode: 'inherit' });
    expect(readLimitForm({ mode: 'own', length: '1.5', unit: 'second' })).toBe(1500);
    expect(readLimitForm({ mode: 'none', length: '', unit: 'second' })).toBe(0);
    expect(readLimitForm({ mode: 'inherit', length: '', unit: 'second' })).toBeNull();
    for (const length of ['', '0', '-1', 'x', '0.0001', '9999999']) {
      expect(readLimitForm({ mode: 'own', length, unit: 'second' })).toBeUndefined();
    }
  });
});

describe('jobStep', () => {
  test('pauses an active job and resumes a paused one', () => {
    const pause = changeOf(jobStep({ id: '2', name: 'sync', active: true }, ctx));
    expect(pause).toMatchObject({ key: 'job:2', title: 'Pause job sync', name: '2', parent: 'cron.job' });
    expect(pause.sql).toContain('active := false');
    expect(changeOf(jobStep({ id: '3', active: false }, ctx)).title).toBe('Resume job 3');
  });
});

test('an engine without a project overview stages nothing', () => {
  expect(jobStep({ id: '2', active: true }, { ...ctx, dialect: 'PostgreSQL' })).toEqual({ kind: 'unstage', key: 'job:2' });
});

test('a change with a warning is confirmed first, and taking one back is not', () => {
  expect(needsConfirmation(extensionStep({ name: 'vector' }, false, ctx))).toBe(true);
  expect(needsConfirmation(extensionStep({ name: 'vector' }, true, ctx))).toBe(false);
  expect(needsConfirmation(extensionUpdateStep({ name: 'vector', newVersion: '1' }, ctx))).toBe(false);
  expect(needsConfirmation({ kind: 'unstage', key: 'k' })).toBe(false);
});

test('stagedFirst keeps the order within each half', () => {
  expect(stagedFirst([1, 2, 3, 4], (n) => n % 2 === 0)).toEqual([2, 4, 1, 3]);
});

describe('stopOutcome', () => {
  test('a query that is gone is told apart from one the server did not stop', () => {
    expect(stopOutcome([{ stopped: true }])).toBe('done');
    expect(stopOutcome([])).toBe('gone');
    expect(stopOutcome([{ stopped: false }])).toBe('refused');
  });
});

describe('localizeApplyError', () => {
  test('translates what the app wrote and leaves the server its words', () => {
    const pt = translatorFor('pt-BR').t;
    expect(localizeApplyError('Nothing was changed: this role sees no user with the id 7{x}.', pt)).toContain('ID 7{x}');
    expect(localizeApplyError('Nothing was changed: this role sees no user with the id 7.', pt)).toStartWith('Nada foi alterado');
    const prefixed = 'Title: Nothing was changed: the anon or authenticated role could still read or change public.mv.';
    expect(localizeApplyError(prefixed, pt)).toMatch(/^Title: Nada foi alterado.*ler ou alterar public\.mv\./);
    expect(localizeApplyError('permission denied for schema auth', pt)).toBe('permission denied for schema auth');
  });
});

describe('extension updates', () => {
  test('an update takes the place of a staged removal, as the two contradict each other', () => {
    const extension = { name: 'vector', newVersion: '0.8' };
    const update = changeOf(extensionUpdateStep(extension, ctx));
    expect(update).toMatchObject({ objectKind: 'extension', action: 'alter', title: 'Update extension vector to 0.8' });
    expect(update.key).toBe(changeOf(extensionStep(extension, false, ctx)).key);
  });
});
