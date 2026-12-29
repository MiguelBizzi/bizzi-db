import { describe, expect, test } from 'bun:test';
import type { TableSchema } from '../../../types';
import { copyView, createView, dropView, planViewChange, viewDraftFrom } from './viewDdl';

describe('sqlserver view ddl', () => {
  test('emits CREATE OR ALTER VIEW as its own statement', () => {
    const plan = createView({
      schema: 'sales',
      name: 'open_orders',
      materialized: false,
      definition: 'SELECT id FROM orders',
      comment: '',
      withData: true,
      recreate: false,
      checkOption: false,
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.statements).toEqual([
      'CREATE OR ALTER VIEW [sales].[open_orders]\nAS\nSELECT id FROM orders;',
    ]);
  });

  test('refuses a materialized view', () => {
    const plan = createView({
      schema: 'sales',
      name: 'open_orders',
      materialized: true,
      definition: 'SELECT id FROM orders',
      comment: '',
      withData: true,
      recreate: false,
      checkOption: false,
    });
    expect(plan.ok).toBe(false);
  });

  test('moves a view to another schema by transferring it', () => {
    const view: TableSchema = {
      id: 'dbo.open_orders',
      schema: 'dbo',
      name: 'open_orders',
      rowCount: 0,
      sizeMb: 0,
      tags: [],
      createdAt: '',
      updatedAt: '',
      columns: [],
      indexes: [],
      viewSql: 'SELECT id FROM orders',
    };
    const plan = planViewChange(view, {
      schema: 'sales',
      name: 'open_orders',
      materialized: false,
      definition: 'SELECT id FROM orders',
      comment: '',
      withData: true,
      recreate: false,
      checkOption: false,
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.statements).toEqual([
      'ALTER SCHEMA [sales] TRANSFER OBJECT::[dbo].[open_orders];',
      'CREATE OR ALTER VIEW [sales].[open_orders]\nAS\nSELECT id FROM orders;',
    ]);
    expect(plan.mode).toBe('alter');
    expect(plan.warnings).toEqual(['Permissions granted on this view are removed when it moves to another schema.']);
  });

  test('an untouched view stages nothing', () => {
    const view: TableSchema = {
      id: 'dbo.open_orders',
      schema: 'dbo',
      name: 'open_orders',
      rowCount: 0,
      sizeMb: 0,
      tags: [],
      createdAt: '',
      updatedAt: '',
      columns: [],
      indexes: [],
      viewSql: 'SELECT id FROM orders',
    };
    const plan = planViewChange(view, viewDraftFrom(view));
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.mode).toBe('none');
    expect(plan.statements).toEqual([]);
    const edited = { ...viewDraftFrom(view), definition: 'SELECT id, total FROM orders' };
    const changed = planViewChange(view, edited);
    expect(changed.ok && changed.statements.length).toBe(1);
  });

  const view = { schema: 'dbo', name: 'v', viewSql: 'SELECT id FROM orders' } as TableSchema;

  test('moves a view before renaming it', () => {
    const plan = planViewChange(view, { ...viewDraftFrom(view), schema: 'sales', name: 'w' });
    expect(plan.ok && plan.statements).toEqual([
      'ALTER SCHEMA [sales] TRANSFER OBJECT::[dbo].[v];',
      'CREATE OR ALTER VIEW [sales].[v]\nAS\nSELECT id FROM orders;',
      "EXEC sp_rename N'[sales].[v]', N'w', N'OBJECT';",
    ]);
  });

  test('renames a view without rewriting it', () => {
    const plan = planViewChange(view, { ...viewDraftFrom(view), name: 'w' });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.statements).toEqual(["EXEC sp_rename N'[dbo].[v]', N'w', N'OBJECT';"]);
    expect(plan.mode).toBe('alter');
    expect(plan.warnings).toEqual([]);
  });

  test('replaces the view under its old name before renaming it', () => {
    const plan = planViewChange(view, {
      ...viewDraftFrom(view),
      name: 'w',
      definition: 'SELECT id, total FROM orders',
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.statements).toEqual([
      'CREATE OR ALTER VIEW [dbo].[v]\nAS\nSELECT id, total FROM orders;',
      "EXEC sp_rename N'[dbo].[v]', N'w', N'OBJECT';",
    ]);
    expect(plan.mode).toBe('replace');
    expect(plan.warnings).toEqual([]);
  });

  test('copies a view as a script that creates it', () => {
    const plan = copyView(view);
    expect(plan.ok && plan.statements).toEqual([
      'CREATE OR ALTER VIEW [dbo].[v]\nAS\nSELECT id FROM orders;',
    ]);
  });

  describe('when the header has options the form cannot keep', () => {
    const REASON = "This view has options the form can't keep. Change it in a SQL query.";
    const bound = {
      ...view,
      viewSql: '-- totals\nCREATE VIEW dbo.v WITH SCHEMABINDING AS SELECT id FROM dbo.orders;',
    };

    test('refuses an edit, a move and a copy', () => {
      const draft = viewDraftFrom(bound);
      for (const change of [
        { definition: 'SELECT id, total FROM dbo.orders' },
        { definition: 'SELECT id, total FROM dbo.orders', name: 'w' },
        { schema: 'sales' },
        { schema: 'sales', name: 'w' },
      ]) {
        expect(planViewChange(bound, { ...draft, ...change })).toEqual({ ok: false, reason: REASON });
      }
      expect(copyView(bound)).toEqual({ ok: false, reason: REASON });
    });

    test('refuses a header the server stored after a semicolon', () => {
      const stored = { ...view, viewSql: ';CREATE VIEW dbo.v AS SELECT id FROM orders' };
      const draft = viewDraftFrom(stored);
      for (const change of [{ definition: 'SELECT 1 AS id' }, { schema: 'sales' }]) {
        expect(planViewChange(stored, { ...draft, ...change })).toEqual({ ok: false, reason: REASON });
      }
      expect(copyView(stored)).toEqual({ ok: false, reason: REASON });
    });

    test('refuses to replace a view whose definition the server hides', () => {
      const hidden = { ...view, viewSql: undefined };
      const draft = { ...viewDraftFrom(hidden), definition: 'SELECT 1 AS id' };
      expect(planViewChange(hidden, draft)).toEqual({ ok: false, reason: REASON });
      expect(copyView(hidden)).toEqual({ ok: false, reason: REASON });
    });

    test('still renames, drops and stages nothing when untouched', () => {
      const draft = viewDraftFrom(bound);
      const renamed = planViewChange(bound, { ...draft, name: 'w' });
      expect(renamed.ok && renamed.statements).toEqual(["EXEC sp_rename N'[dbo].[v]', N'w', N'OBJECT';"]);
      const dropped = dropView(bound);
      expect(dropped.ok && dropped.statements).toEqual(['DROP VIEW [dbo].[v];']);
      const untouched = planViewChange(bound, draft);
      expect(untouched.ok && untouched.mode).toBe('none');
    });
  });
});
