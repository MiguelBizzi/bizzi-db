import { describe, expect, test } from 'bun:test';
import type { RoutineDefinition } from '../../../types';
import {
  createRoutine,
  emptyRoutineDraft,
  planRoutineChange,
  routineDraftFrom,
  validateRoutine,
} from './routineDdl';

describe('mysql routine ddl', () => {
  test('wraps a function in DELIMITER and rejects OUT parameters', () => {
    const draft = emptyRoutineDraft('shop', 'function');
    draft.name = 'role_rank';
    draft.returns = { kind: 'type', type: 'INT', setOf: false };
    draft.volatility = 'immutable';
    draft.dataAccess = 'NO SQL';
    draft.body = 'RETURN 1';
    draft.parameters = [{ mode: 'in', name: 'role_name', dataType: 'VARCHAR(32)', default: '' }];
    const plan = createRoutine(draft);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.statements[0]).toContain('DELIMITER $$');
    expect(plan.statements[0]).toContain('CREATE FUNCTION `shop`.`role_rank`');
    expect(plan.statements[0]).toContain('DETERMINISTIC');
    expect(plan.statements[0]).toContain('NO SQL');
    expect(plan.transactional).toBe(false);

    draft.parameters[0].mode = 'out';
    expect(validateRoutine(draft).join(' ')).toContain('IN only');
  });

  test('an edit creates a temporary routine before dropping the original', () => {
    const draft = emptyRoutineDraft('shop', 'procedure');
    draft.name = 'touch_user';
    draft.body = 'BEGIN\n  SELECT 1;\nEND';
    draft.parameters = [{ mode: 'in', name: 'uid', dataType: 'BIGINT', default: '' }];
    const original = { schema: 'shop', name: 'touch_user', kind: 'procedure', parameters: [] } as unknown as RoutineDefinition;
    const plan = planRoutineChange(original, '', draft);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const sql = plan.statements[0];
    const probe = sql.indexOf('CREATE PROCEDURE `shop`.`touch_user__bnew`');
    const drop = sql.indexOf('DROP PROCEDURE IF EXISTS `shop`.`touch_user`$$');
    const create = sql.indexOf('CREATE PROCEDURE `shop`.`touch_user` (');
    expect(probe).toBeGreaterThanOrEqual(0);
    expect(probe).toBeLessThan(drop);
    expect(drop).toBeLessThan(create);
    expect(sql).toContain('DROP PROCEDURE IF EXISTS `shop`.`touch_user__bnew`');
    expect(plan.warnings[0]).toContain('temporary name');
  });

  test('a non-deterministic function that contains SQL warns about errno 1418', () => {
    const draft = emptyRoutineDraft('shop', 'function');
    expect(draft.dataAccess).toBe('READS SQL DATA');
    draft.name = 'touch';
    draft.body = 'RETURN 1';
    draft.dataAccess = 'CONTAINS SQL';
    const plan = createRoutine(draft);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.warnings.join(' ')).toContain('1418');
  });

  test('an edit keeps the catalog data-access characteristic', () => {
    const original = {
      schema: 'shop',
      name: 'user_label',
      kind: 'function',
      volatility: 'immutable',
      dataAccess: 'READS SQL DATA',
      securityDefiner: false,
      parameters: [],
    } as unknown as RoutineDefinition;
    const draft = routineDraftFrom(original, 'RETURN 1');
    expect(draft.dataAccess).toBe('READS SQL DATA');
    expect(draft.volatility).toBe('immutable');
  });

  test('an untouched routine stages nothing', () => {
    const original = {
      schema: 'shop',
      name: 'touch_user',
      kind: 'procedure',
      parameters: [{ mode: 'in', name: 'uid', dataType: 'BIGINT' }],
      securityDefiner: true,
      dataAccess: 'MODIFIES SQL DATA',
    } as unknown as RoutineDefinition;
    const body = 'BEGIN\n  SELECT 1;\nEND';
    const draft = routineDraftFrom(original, body);
    const plan = planRoutineChange(original, body, draft);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.mode).toBe('none');
    expect(plan.statements).toEqual([]);
    const edited = planRoutineChange(original, body, { ...draft, body: 'BEGIN\n  SELECT 2;\nEND' });
    expect(edited.ok && edited.mode).toBe('recreate');
  });

  test('writes the mode of a procedure parameter and none for a function', () => {
    const procedure = emptyRoutineDraft('shop', 'procedure');
    procedure.name = 'count_users';
    procedure.parameters = [{ mode: 'out', name: 'total', dataType: 'INT', default: '' }];
    const created = createRoutine(procedure);
    expect(created.ok && created.statements).toEqual([
      'DELIMITER $$\nCREATE PROCEDURE `shop`.`count_users` (OUT `total` INT)\nMODIFIES SQL DATA\nSQL SECURITY INVOKER\nBEGIN\n  \nEND$$\nDELIMITER ;',
    ]);

    const fn = emptyRoutineDraft('shop', 'function');
    fn.name = 'twice';
    fn.parameters = [{ mode: 'in', name: 'n', dataType: 'INT', default: '' }];
    const plan = createRoutine(fn);
    expect(plan.ok && plan.statements).toEqual([
      'DELIMITER $$\nCREATE FUNCTION `shop`.`twice` (`n` INT)\nRETURNS INT\nREADS SQL DATA\nSQL SECURITY INVOKER\nRETURN NULL$$\nDELIMITER ;',
    ]);
  });

  test('loads out and inout parameters from the catalog', () => {
    const original = {
      schema: 'shop',
      name: 'swap',
      kind: 'procedure',
      parameters: [
        { mode: 'out', name: 'a', dataType: 'INT' },
        { mode: 'inout', name: 'b', dataType: 'INT' },
      ],
    } as unknown as RoutineDefinition;
    const modes = routineDraftFrom(original, 'BEGIN\nEND').parameters.map((param) => param.mode);
    expect(modes).toEqual(['out', 'inout']);
  });

  test.each(['CONTAINS SQL', 'NO SQL', 'READS SQL DATA', 'MODIFIES SQL DATA'])(
    'loads %s from the catalog',
    (dataAccess) => {
      for (const kind of ['function', 'procedure']) {
        const original = { schema: 'shop', name: 'r', kind, parameters: [], dataAccess } as unknown as RoutineDefinition;
        expect(routineDraftFrom(original, 'RETURN 1').dataAccess as string).toBe(dataAccess);
      }
    },
  );

  test.each(['NO SQL', 'READS SQL DATA'] as const)('does not warn about errno 1418 for %s', (dataAccess) => {
    const draft = { ...emptyRoutineDraft('shop', 'function'), name: 'f', body: 'RETURN 1', dataAccess };
    const plan = createRoutine(draft);
    expect(plan.ok && plan.warnings).toEqual([]);
  });
});
