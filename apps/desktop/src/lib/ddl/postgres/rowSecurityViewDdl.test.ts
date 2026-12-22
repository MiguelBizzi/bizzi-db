import { describe, expect, test } from 'bun:test';
import type { TableSchema } from '../../../types';
import { objectDdlFor } from '../registry';
import type { DdlPlan, DdlResult, ViewDraft } from '../types';

const supabase = objectDdlFor('Supabase')!;
const postgres = objectDdlFor('PostgreSQL')!;

function plan(result: DdlResult): DdlPlan {
  if (!result.ok) throw new Error(result.reason);
  return result;
}

const named = (draft: ViewDraft): ViewDraft => ({ ...draft, name: 'v', definition: 'SELECT 1' });

const view = (extra: Partial<TableSchema> = {}) =>
  ({
    id: 'public.v',
    name: 'v',
    schema: 'public',
    tags: [],
    columns: [],
    indexes: [],
    isView: true,
    viewSql: 'SELECT 1',
    ...extra,
  }) as unknown as TableSchema;

describe('a new view', () => {
  test('runs as the caller from PostgreSQL 15 on', () => {
    for (const version of [150000, 170011]) {
      const result = plan(supabase.createView(named(supabase.emptyViewDraft('public', version))));
      expect(result.statements).toEqual([
        'CREATE VIEW "public"."v" WITH (security_invoker = true) AS\nSELECT 1;',
      ]);
      expect(result.warnings).toEqual([]);
    }
  });

  test('warns when the server cannot do that, or its version is unknown', () => {
    for (const version of [140012, undefined]) {
      const draft = supabase.emptyViewDraft('public', version);
      expect(draft.securityInvoker).toBeUndefined();
      const result = plan(supabase.createView(named(draft)));
      expect(result.statements).toEqual(['CREATE VIEW "public"."v" AS\nSELECT 1;']);
      expect(result.warnings.join(' ')).toContain('row level security');
    }
  });

  test('warns when the user turns it off', () => {
    const draft = { ...named(supabase.emptyViewDraft('public', 170000)), securityInvoker: false };
    const result = plan(supabase.createView(draft));
    expect(result.statements).toEqual(['CREATE VIEW "public"."v" AS\nSELECT 1;']);
    expect(result.warnings.join(' ')).toContain('row level security');
  });

  test('a materialized view cannot run as the caller, so it warns', () => {
    const draft = { ...named(supabase.emptyViewDraft('public', 170000)), materialized: true };
    const result = plan(supabase.createView(draft));
    expect(result.statements).toEqual(['CREATE MATERIALIZED VIEW "public"."v" AS\nSELECT 1;']);
    expect(result.warnings.join(' ')).toContain('row level security');
  });

  test('plain PostgreSQL is untouched', () => {
    const draft = postgres.emptyViewDraft('public', 170000);
    expect('securityInvoker' in draft).toBe(false);
    const result = plan(postgres.createView(named(draft)));
    expect(result.statements).toEqual(['CREATE VIEW "public"."v" AS\nSELECT 1;']);
    expect(result.warnings).toEqual([]);
  });
});

describe('an edited view', () => {
  const change = (ddl: typeof supabase, table: TableSchema, patch: Partial<ViewDraft>) =>
    plan(ddl.planViewChange(table, { ...ddl.viewDraftFrom(table), ...patch }));

  test('warns only when its options are unknown and would be replaced', () => {
    const warned = (table: TableSchema, patch: Partial<ViewDraft>) =>
      change(supabase, table, patch).warnings.some((text) => text.includes('could not be read'));
    expect(warned(view(), { definition: 'SELECT 2' })).toBe(true);
    expect(warned(view(), { definition: 'SELECT 2', recreate: true })).toBe(true);
    expect(warned(view(), { name: 'w' })).toBe(false);
    expect(warned(view({ viewOptions: [] }), { definition: 'SELECT 2' })).toBe(false);
  });

  test('plain PostgreSQL never warns about options', () => {
    const { warnings } = change(postgres, view(), { definition: 'SELECT 2' });
    expect(warnings).toHaveLength(1);
  });
});

describe('a copied view', () => {
  const options = [{ name: 'security_invoker', value: 'true' }];
  const copy = (ddl: typeof supabase, table: TableSchema) => plan(ddl.copyView(table));

  test('keeps the options it has', () => {
    const result = copy(supabase, view({ viewOptions: options }));
    expect(result.statements).toEqual([
      'CREATE VIEW "public"."v" WITH (security_invoker = true) AS\nSELECT 1;',
    ]);
    expect(result.warnings).toEqual([]);
  });

  test('keeps the options of a materialized view and its comment', () => {
    const table = view({
      isMaterialized: true,
      viewOptions: [{ name: 'fillfactor', value: '70' }],
      description: 'Totals',
    });
    expect(copy(supabase, table).statements).toEqual([
      'CREATE MATERIALIZED VIEW "public"."v" WITH (fillfactor = 70) AS\nSELECT 1;',
      'COMMENT ON MATERIALIZED VIEW "public"."v" IS \'Totals\';',
    ]);
  });

  test('warns when the options could not be read', () => {
    const result = copy(supabase, view());
    expect(result.statements).toEqual(['CREATE VIEW "public"."v" AS\nSELECT 1;']);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain('security_invoker');
    expect(copy(supabase, view({ viewOptions: [] })).warnings).toEqual([]);
  });

  test('reads in plain PostgreSQL as a new view from the same draft', () => {
    for (const table of [view(), view({ isMaterialized: true, description: 'Totals' })]) {
      const result = copy(postgres, table);
      expect(result.statements).toEqual(plan(postgres.createView(postgres.viewDraftFrom(table))).statements);
      expect(result.warnings).toEqual([]);
    }
  });
});
