import { describe, expect, test } from 'bun:test';
import { tEn, translatorFor } from '../i18n';
import type { DatabaseDialect, PolicyDefinition, TableSchema } from '../types';
import {
  createTableScript,
  enableRowSecurityStep,
  policyDropChange,
  policyTarget,
  rowSecurityLabel,
  rowSecurityShown,
  rowSecurityStep,
} from './accessChanges';

const policy: PolicyDefinition = { name: 'own rows', command: 'SELECT', permissive: true, roles: ['authenticated'] };

const table = (extra: Partial<TableSchema> = {}): TableSchema => ({
  id: 'public.todos',
  schema: 'public',
  name: 'todos',
  rowCount: 0,
  sizeMb: 0,
  tags: [],
  columns: [],
  indexes: [],
  createdAt: '',
  updatedAt: '',
  rowSecurity: false,
  policies: [],
  ...extra,
});

const staged = (target: TableSchema, next: boolean) => {
  const step = rowSecurityStep(target, next, 'Supabase', tEn);
  if (step.kind !== 'stage') throw new Error('expected a staged change');
  return step.change;
};

describe('rowSecurityStep', () => {
  test('stages enabling under the table key and warns when no policy exists', () => {
    expect(staged(table(), true)).toEqual({
      key: 'rls:public.todos',
      tableId: 'public.todos',
      objectKind: 'rowSecurity',
      action: 'alter',
      schema: 'public',
      name: 'todos',
      title: 'Enable row level security on todos',
      sql: 'ALTER TABLE "public"."todos" ENABLE ROW LEVEL SECURITY;',
      transactional: true,
      warnings: ['The API roles cannot read or write this table until you add a policy.'],
    });
    expect(staged(table({ policies: [policy] }), true).warnings).toEqual([]);
  });

  test('stages disabling with a warning about open access', () => {
    const change = staged(table({ rowSecurity: true }), false);
    expect(change.title).toBe('Disable row level security on todos');
    expect(change.sql).toBe('ALTER TABLE "public"."todos" DISABLE ROW LEVEL SECURITY;');
    expect(change.warnings).toEqual(['Any role with a grant on this table can read and write it through the API.']);
  });

  test('going back to the current state removes the staged change', () => {
    expect(rowSecurityStep(table(), false, 'Supabase', tEn)).toEqual({ kind: 'unstage', key: 'rls:public.todos' });
    expect(rowSecurityStep(table({ rowSecurity: true }), true, 'Supabase', tEn)).toEqual({
      kind: 'unstage',
      key: 'rls:public.todos',
    });
  });

  test('writes its copy in the chosen language', () => {
    const step = rowSecurityStep(table(), true, 'Supabase', translatorFor('es').t);
    expect(step.kind).toBe('stage');
    if (step.kind !== 'stage') throw new Error('expected a staged change');
    expect(step.change.title).toBe('Activar la seguridad a nivel de fila en todos');
  });
});

describe('rowSecurityShown', () => {
  test('follows the staged change over the current state', () => {
    expect(rowSecurityShown(table(), undefined, 'Supabase')).toBe(false);
    expect(rowSecurityShown(table(), staged(table(), true), 'Supabase')).toBe(true);
    const enabled = table({ rowSecurity: true });
    expect(rowSecurityShown(enabled, staged(enabled, false), 'Supabase')).toBe(false);
  });

  test('reads a staged change that the database has since caught up with', () => {
    expect(rowSecurityShown(table({ rowSecurity: true }), staged(table(), true), 'Supabase')).toBe(true);
  });

  test('stays unknown when row level security could not be read', () => {
    expect(rowSecurityShown(table({ rowSecurity: undefined }), undefined, 'Supabase')).toBeUndefined();
  });
});

describe('policyDropChange', () => {
  test('stages a drop under the policy key', () => {
    expect(policyDropChange(table(), 'own rows', 'Supabase', tEn)).toEqual({
      key: 'policy:public.todos:own rows',
      tableId: 'public.todos',
      objectKind: 'policy',
      action: 'drop',
      schema: 'public',
      name: 'own rows',
      parent: 'public.todos',
      title: 'Delete policy own rows from todos',
      sql: 'DROP POLICY "own rows" ON "public"."todos";',
      transactional: true,
      warnings: [],
    });
  });
});

describe('policyTarget', () => {
  const tables = [table(), table({ id: 'auth.users', managed: true }), table({ id: 'public.v', isView: true })];

  test('is the table of the active tab, managed ones included', () => {
    expect(policyTarget('Supabase', tables, 'public.todos')?.id).toBe('public.todos');
    expect(policyTarget('Supabase', tables, 'auth.users')?.id).toBe('auth.users');
  });

  test('is nothing for a view, a missing table or an engine without policies', () => {
    expect(policyTarget('Supabase', tables, 'public.v')).toBeUndefined();
    expect(policyTarget('Supabase', tables, undefined)).toBeUndefined();
    expect(policyTarget('PostgreSQL', tables, 'public.todos')).toBeUndefined();
    expect(policyTarget(undefined, undefined, 'public.todos')).toBeUndefined();
  });
});

describe('createTableScript', () => {
  const create = 'CREATE TABLE "public"."t" (\n  "id" bigint\n);';
  const script = (dialect: DatabaseDialect, rowSecurity: boolean) =>
    createTableScript(create, { schema: 'public', name: 't' }, dialect, rowSecurity);

  test('enables row level security after creating the table, in one transaction', () => {
    expect(script('Supabase', true)).toBe(
      `BEGIN;\n${create}\nALTER TABLE "public"."t" ENABLE ROW LEVEL SECURITY;\nCOMMIT;`,
    );
  });

  test('is the plain statement when unchecked or unsupported', () => {
    expect(script('Supabase', false)).toBe(create);
    expect(script('PostgreSQL', true)).toBe(create);
    expect(createTableScript('', { schema: 'public', name: '' }, 'Supabase', true)).toBe('');
  });
});

describe('rowSecurityLabel', () => {
  test('states the current value when nothing is staged', () => {
    expect(rowSecurityLabel(true, false, tEn)).toBe('On');
    expect(rowSecurityLabel(false, false, tEn)).toBe('Off');
  });

  test('says a staged value is not applied yet', () => {
    expect(rowSecurityLabel(true, true, tEn)).toBe('On after you apply');
    expect(rowSecurityLabel(false, true, tEn)).toBe('Off after you apply');
  });
});

describe('policyDropChange warnings', () => {
  const restrictive: PolicyDefinition = { ...policy, name: 'tenant', permissive: false };
  const target = table({ policies: [policy, restrictive] });

  test('warns that dropping a restrictive policy widens access', () => {
    expect(policyDropChange(target, 'tenant', 'Supabase', tEn).warnings).toEqual([
      'Dropping a restrictive policy lets the remaining policies allow rows it was blocking.',
    ]);
  });

  test('has no warning for a permissive policy', () => {
    expect(policyDropChange(target, 'own rows', 'Supabase', tEn).warnings).toEqual([]);
  });
});

describe('enableRowSecurityStep', () => {
  test('stages enabling even when the cached schema says it is already on', () => {
    for (const rowSecurity of [true, false, undefined]) {
      expect(enableRowSecurityStep(table({ rowSecurity }), 'Supabase', tEn)).toMatchObject({
        kind: 'stage',
        change: { key: 'rls:public.todos', sql: 'ALTER TABLE "public"."todos" ENABLE ROW LEVEL SECURITY;' },
      });
    }
  });
});
