import { describe, expect, test } from 'bun:test';
import type { TableSchema } from '../../../types';
import { createView, planViewChange, viewDraftFrom } from './viewDdl';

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

  test('moves a view to another schema by dropping it and creating it there', () => {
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
      'DROP VIEW [dbo].[open_orders];',
      'CREATE VIEW [sales].[open_orders]\nAS\nSELECT id FROM orders;',
    ]);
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
});
