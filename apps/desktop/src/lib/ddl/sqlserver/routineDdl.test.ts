import { describe, expect, test } from 'bun:test';
import type { RoutineDefinition } from '../../../types';
import { createRoutine, dropRoutine, planRoutineChange, routineDraftFrom } from './routineDdl';
import type { RoutineDraft } from '../types';

function draft(overrides: Partial<RoutineDraft> = {}): RoutineDraft {
  return {
    schema: 'dbo',
    name: 'touch',
    kind: 'procedure',
    parameters: [{ name: 'id', dataType: 'int', mode: 'out', default: '' }],
    returns: { kind: 'type', type: 'int', setOf: false },
    language: 'T-SQL',
    body: 'SET @id = 1',
    volatility: 'volatile',
    strict: false,
    securityDefiner: true,
    parallel: '',
    leakproof: false,
    cost: '',
    rows: '',
    comment: '',
    ...overrides,
  };
}

describe('sqlserver routine ddl', () => {
  test('emits CREATE OR ALTER PROCEDURE with OUTPUT and EXECUTE AS', () => {
    const plan = createRoutine(draft());
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.statements[0]).toContain('CREATE OR ALTER PROCEDURE [dbo].[touch]');
    expect(plan.statements[0]).toContain('@id int OUTPUT');
    expect(plan.statements[0]).toContain('WITH EXECUTE AS OWNER');
    expect(plan.statements[0]).toContain('AS\nBEGIN\nSET @id = 1\nEND');
  });

  test('emits OUTPUT for an inout parameter', () => {
    const plan = createRoutine(
      draft({ parameters: [{ name: 'id', dataType: 'int', mode: 'inout', default: '' }] }),
    );
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.statements[0]).toContain('@id int OUTPUT');
  });

  test('emits a scalar function', () => {
    const plan = createRoutine(
      draft({
        kind: 'function',
        name: 'twice',
        parameters: [{ name: 'n', dataType: 'int', mode: 'in', default: '' }],
        body: 'RETURN @n * 2',
        securityDefiner: false,
      }),
    );
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.statements[0]).toContain('CREATE OR ALTER FUNCTION [dbo].[twice](@n int)');
    expect(plan.statements[0]).toContain('RETURNS int');
  });

  test('an untouched routine stages nothing', () => {
    const original = {
      schema: 'dbo',
      name: 'twice',
      kind: 'function',
      parameters: [{ mode: 'in', name: '@n', dataType: 'int' }],
      returnType: 'int',
      returnsSet: false,
      securityDefiner: false,
    } as unknown as RoutineDefinition;
    const body = 'RETURN @n * 2';
    const unchanged = routineDraftFrom(original, body);
    const plan = planRoutineChange(original, body, unchanged);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.mode).toBe('none');
    expect(plan.statements).toEqual([]);
    const edited = planRoutineChange(original, body, { ...unchanged, body: 'RETURN @n * 3' });
    expect(edited.ok && edited.statements.length).toBe(1);
  });

  const touchUser = {
    schema: 'dbo',
    name: 'touch_user',
    kind: 'procedure',
    parameters: [],
    returnsSet: false,
    securityDefiner: false,
  } as unknown as RoutineDefinition;
  const touchUserDraft = (overrides: Partial<RoutineDraft>) => ({
    ...routineDraftFrom(touchUser, 'SELECT 1'),
    ...overrides,
  });

  test('moves a routine to another schema', () => {
    const plan = planRoutineChange(touchUser, 'SELECT 1', touchUserDraft({ schema: 'sales' }));
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.statements).toEqual([
      'ALTER SCHEMA [sales] TRANSFER OBJECT::[dbo].[touch_user];',
      'CREATE OR ALTER PROCEDURE [sales].[touch_user]\nAS\nBEGIN\nSELECT 1\nEND',
    ]);
    expect(plan.transactional).toBe(true);
    expect(plan.mode).toBe('alter');
    expect(plan.warnings).toEqual(['Permissions granted on this routine are removed when it moves to another schema.']);
  });

  test('moves a function before renaming it', () => {
    const fn = { ...touchUser, name: 'twice', kind: 'function', returnType: 'int' } as RoutineDefinition;
    const draft = { ...routineDraftFrom(fn, 'RETURN 2'), schema: 'sales', name: 'double' };
    const plan = planRoutineChange(fn, 'RETURN 2', draft);
    expect(plan.ok && plan.statements).toEqual([
      'ALTER SCHEMA [sales] TRANSFER OBJECT::[dbo].[twice];',
      'CREATE OR ALTER FUNCTION [sales].[twice]()\nRETURNS int\nAS\nBEGIN\nRETURN 2\nEND',
      "EXEC sp_rename N'[sales].[twice]', N'double', N'OBJECT';",
    ]);
  });

  test('renames a routine in place', () => {
    const plan = planRoutineChange(touchUser, 'SELECT 1', touchUserDraft({ name: 'touch' }));
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.statements).toEqual([
      "EXEC sp_rename N'[dbo].[touch_user]', N'touch', N'OBJECT';",
      'CREATE OR ALTER PROCEDURE [dbo].[touch]\nAS\nBEGIN\nSELECT 1\nEND',
    ]);
    expect(plan.warnings).toEqual([]);
  });

  test.each([
    'BEGIN TRY\nSELECT 1\nEND TRY\nBEGIN CATCH\nTHROW\nEND CATCH',
    'BEGIN\nSELECT 1\nEND\nSELECT 2',
    '-- first\n/* then /* nested */ */ begin\nSELECT 1\nEND',
  ])('writes a body that opens with a block as it is: %s', (body) => {
    const plan = createRoutine(draft({ body, parameters: [], securityDefiner: false }));
    expect(plan.ok && plan.statements).toEqual([`CREATE OR ALTER PROCEDURE [dbo].[touch]\nAS\n${body}`]);
  });

  test('wraps a body whose first word only starts with begin', () => {
    const plan = createRoutine(draft({ body: 'beginning: SELECT 1', parameters: [], securityDefiner: false }));
    expect(plan.ok && plan.statements[0]).toContain('AS\nBEGIN\nbeginning: SELECT 1\nEND');
  });

  describe('when the header has options the form cannot keep', () => {
    const REASON = "This routine has options the form can't keep. Change it in a SQL query.";
    const source = 'CREATE PROCEDURE dbo.touch_user WITH RECOMPILE AS SELECT 1';
    const opaque = routineDraftFrom(touchUser, source);

    test('refuses an edit and a move', () => {
      for (const change of [
        { body: 'SELECT 2' },
        { body: 'SELECT 2', name: 'touch' },
        { securityDefiner: true },
        { parameters: [{ name: 'id', dataType: 'int', mode: 'in' as const, default: '' }] },
        { schema: 'sales' },
      ]) {
        expect(planRoutineChange(touchUser, source, { ...opaque, ...change })).toEqual({
          ok: false,
          reason: REASON,
        });
      }
    });

    test('refuses a header the server stored after a semicolon', () => {
      const stored = ';CREATE PROC dbo.touch_user AS SELECT 1';
      for (const change of [{ body: 'SELECT 2' }, { schema: 'sales' }]) {
        const plan = planRoutineChange(touchUser, stored, { ...routineDraftFrom(touchUser, stored), ...change });
        expect(plan).toEqual({ ok: false, reason: REASON });
      }
    });

    test('still renames, drops and stages nothing when untouched', () => {
      const renamed = planRoutineChange(touchUser, source, { ...opaque, name: 'touch' });
      expect(renamed.ok && renamed.statements).toEqual([
        "EXEC sp_rename N'[dbo].[touch_user]', N'touch', N'OBJECT';",
      ]);
      const dropped = dropRoutine(touchUser);
      expect(dropped.ok && dropped.statements).toEqual(['DROP PROCEDURE [dbo].[touch_user];']);
      const untouched = planRoutineChange(touchUser, source, opaque);
      expect(untouched.ok && untouched.mode).toBe('none');
    });
  });
});
