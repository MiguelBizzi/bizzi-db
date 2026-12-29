import { describe, expect, test } from 'bun:test';
import {
  applyAllScripts,
  dropConnectionsSchemaChanges,
  planApply,
  policyChangeKey,
  publicationKey,
  rowSecurityKey,
  withoutAccessChanges,
  removeSchemaChange,
  schemaChangeScript,
  sendInOrder,
  stageSchemaChange,
  stagedFromPlan,
  validatorChangeKey,
  type StagedSchemaChange,
} from './schemaQueue';

function change(overrides: Partial<StagedSchemaChange> = {}): StagedSchemaChange {
  return {
    key: 'index:shop.idx_a',
    objectKind: 'index',
    action: 'drop',
    schema: 'shop',
    name: 'idx_a',
    title: 'Delete index idx_a',
    sql: 'DROP INDEX "shop"."idx_a";',
    transactional: true,
    warnings: [],
    ...overrides,
  };
}

describe('stageSchemaChange', () => {
  test('appends new objects and replaces a change to the same object in place', () => {
    const a = change();
    const b = change({ key: 'routine:shop.f()', name: 'f' });
    const queue = stageSchemaChange(stageSchemaChange([], a), b);
    expect(queue.map((c) => c.key)).toEqual([a.key, b.key]);
    const replaced = stageSchemaChange(queue, change({ action: 'alter', title: 'Rename' }));
    expect(replaced.map((c) => c.key)).toEqual([a.key, b.key]);
    expect(replaced[0].title).toBe('Rename');
  });

  test('removes by key', () => {
    expect(removeSchemaChange([change()], 'index:shop.idx_a', undefined)).toEqual([]);
  });
});

describe('schemaChangeScript', () => {
  test('wraps multi-statement transactional changes in a transaction', () => {
    expect(schemaChangeScript(change(), 'PostgreSQL')).toBe('DROP INDEX "shop"."idx_a";');
    expect(schemaChangeScript(change({ sql: 'DROP INDEX a;\nCREATE INDEX a ON t (x);' }), 'PostgreSQL')).toBe(
      'BEGIN;\nDROP INDEX a;\nCREATE INDEX a ON t (x);\nCOMMIT;'
    );
    expect(
      schemaChangeScript(change({ sql: 'CREATE INDEX CONCURRENTLY b ON t (x);\nDROP INDEX CONCURRENTLY a;', transactional: false }), 'PostgreSQL')
    ).toBe('CREATE INDEX CONCURRENTLY b ON t (x);\nDROP INDEX CONCURRENTLY a;');
  });

  test('wraps SQL Server batches separated by GO', () => {
    const sql = 'CREATE OR ALTER VIEW [dbo].[v] AS\nSELECT 1\nGO\nCREATE OR ALTER VIEW [dbo].[w] AS\nSELECT 2';
    expect(schemaChangeScript(change({ sql }), 'SQLServer')).toBe(
      `SET XACT_ABORT ON;\nBEGIN TRANSACTION;\nGO\n${sql}\nGO\nCOMMIT TRANSACTION;`,
    );
  });
});

describe('applyAllScripts', () => {
  test('runs row changes and transactional schema changes in one transaction, the rest after', () => {
    const scripts = applyAllScripts('UPDATE t SET a = 1 WHERE id = 1;', [
      change(),
      change({ key: 'c', sql: 'CREATE INDEX CONCURRENTLY n ON t (x);', transactional: false }),
      change({ key: 'd', sql: 'ALTER TABLE t DROP COLUMN z;' }),
    ], { dialect: 'PostgreSQL' });
    expect(scripts).toEqual([
      'BEGIN;\nUPDATE t SET a = 1 WHERE id = 1;\nDROP INDEX "shop"."idx_a";\nALTER TABLE t DROP COLUMN z;\nCOMMIT;',
      'CREATE INDEX CONCURRENTLY n ON t (x);',
    ]);
  });

  test('keeps DDL outside the transaction when the engine commits DDL implicitly', () => {
    const scripts = applyAllScripts(
      'UPDATE t SET a = 1 WHERE id = 1;',
      [change({ sql: 'ALTER TABLE t ADD COLUMN z int;' })],
      { transactionalDdl: false, dialect: 'PostgreSQL' },
    );
    expect(scripts).toEqual([
      'BEGIN;\nUPDATE t SET a = 1 WHERE id = 1;\nCOMMIT;',
      'ALTER TABLE t ADD COLUMN z int;',
    ]);
  });

  test('is empty when nothing is staged', () => {
    expect(applyAllScripts('', [], { dialect: 'PostgreSQL' })).toEqual([]);
    expect(applyAllScripts('', [change({ transactional: false })], { dialect: 'PostgreSQL' })).toEqual(['DROP INDEX "shop"."idx_a";']);
  });

  test('applyAllScripts skips document schema ops', () => {
    const documentOp = change({
      key: 'index:shop.users.email_1',
      sql: 'db.users.dropIndex("email_1")',
      transactional: false,
      document: { kind: 'dropIndex', ns: { database: 'shop', collection: 'users' }, name: 'email_1' },
    });
    expect(applyAllScripts('', [documentOp], { dialect: 'PostgreSQL' })).toEqual([]);
    expect(applyAllScripts('', [change(), documentOp], { dialect: 'PostgreSQL' })).toEqual([
      'BEGIN;\nDROP INDEX "shop"."idx_a";\nCOMMIT;',
    ]);
  });

  test('keeps each SQL Server batch first in its own batch inside the transaction', () => {
    const procedure = 'CREATE OR ALTER PROCEDURE [dbo].[p]\nAS\nBEGIN\nSELECT 1\nEND';
    const scripts = applyAllScripts('INSERT INTO [dbo].[t] ([id]) VALUES (1);', [change({ sql: procedure })], {
      dialect: 'SQLServer',
    });
    expect(scripts).toEqual([
      `SET XACT_ABORT ON;\nBEGIN TRANSACTION;\nGO\nINSERT INTO [dbo].[t] ([id]) VALUES (1);\nGO\n${procedure}\nGO\nCOMMIT TRANSACTION;`,
    ]);
  });
});

describe('planApply', () => {
  const mysql = { transactionalDdl: false, dialect: 'MySQL' } as const;
  const a = change({ key: 'a', sql: 'CREATE INDEX a ON t (x);', transactional: true });
  const b = change({ key: 'b', sql: 'CREATE INDEX b ON t (y);', transactional: true });

  test('an engine that commits DDL sends every schema change on its own', () => {
    expect(planApply('', [a, b], mysql)).toEqual({ transaction: null, separate: [a, b] });
  });

  test('its transaction holds the rows and claims no schema change', () => {
    const plan = planApply('UPDATE t SET x = 1 WHERE id = 1;', [a], mysql);
    expect(plan.transaction?.changes).toEqual([]);
    expect(plan.transaction?.sql).toContain('UPDATE t SET x = 1');
    expect(plan.transaction?.sql).not.toContain('CREATE INDEX');
    expect(plan.separate).toEqual([a]);
  });

  test('transactional DDL joins the rows', () => {
    const plan = planApply('', [a, change({ key: 'c', transactional: false })], { dialect: 'PostgreSQL' });
    expect(plan.transaction?.changes).toEqual([a]);
    expect(plan.separate.map((c) => c.key)).toEqual(['c']);
  });

  test('leaves out document changes and blank SQL', () => {
    const documentOp = change({
      sql: 'db.users.dropIndex("email_1")',
      document: { kind: 'dropIndex', ns: { database: 'shop', collection: 'users' }, name: 'email_1' },
    });
    expect(planApply('', [documentOp, change({ sql: ' ', transactional: false })], { dialect: 'PostgreSQL' })).toEqual({
      transaction: null,
      separate: [],
    });
  });
});

describe('validatorChangeKey', () => {
  test('one staged validator change per collection', () => {
    expect(validatorChangeKey({ database: 'shop', name: 'users' })).toBe('validator:shop.users');
  });
});

describe('stagedFromPlan', () => {
  test('joins statements without BEGIN/COMMIT and keeps the plan flags', () => {
    const staged = stagedFromPlan(
      { statements: ['DROP INDEX a;', 'CREATE INDEX a ON t (x);'], transactional: true, warnings: ['w'] },
      { key: 'k', objectKind: 'index', action: 'recreate', schema: 's', name: 'a', title: 'Rebuild a' },
      'PostgreSQL',
    );
    expect(staged.sql).toBe('DROP INDEX a;\nCREATE INDEX a ON t (x);');
    expect(staged.transactional).toBe(true);
    expect(staged.warnings).toEqual(['w']);
  });

  test('separates SQL Server statements with GO so a module stays first in its batch', () => {
    const rename = "EXEC sp_rename N'[dbo].[a]', N'b', N'OBJECT';";
    const create = 'CREATE OR ALTER PROCEDURE [dbo].[b]\nAS\nBEGIN\nSELECT 1\nEND';
    const staged = stagedFromPlan(
      { statements: [rename, create], transactional: true, warnings: [] },
      { key: 'k', objectKind: 'procedure', action: 'alter', schema: 'dbo', name: 'b', title: 'Edit b' },
      'SQLServer',
    );
    expect(staged.sql).toBe(`${rename}\nGO\n${create}`);
  });
});

describe('access changes', () => {
  const table = { id: 'public.todos' };

  test('have one key per table setting, policy and publication', () => {
    expect(rowSecurityKey(table)).toBe('rls:public.todos');
    expect(policyChangeKey(table, 'own rows')).toBe('policy:public.todos:own rows');
    expect(publicationKey('supabase_realtime', table)).toBe('publication:supabase_realtime:public.todos');
  });

  test("leave with their table when it is dropped, and only on that connection", () => {
    const access = (key: string, tableId: string, connectionId = 'a') => change({ key, tableId, connectionId });
    const queue = [
      access(rowSecurityKey(table), table.id),
      access(policyChangeKey(table, 'p'), table.id),
      access(publicationKey('pub', table), table.id),
      access(rowSecurityKey({ id: 'public.notes' }), 'public.notes'),
      access(rowSecurityKey(table), table.id, 'b'),
      change({ connectionId: 'a' }),
    ];
    expect(withoutAccessChanges(queue, 'a', table.id)).toEqual(queue.slice(3));
  });
});

describe('two connections with the same table', () => {
  const rls = (connectionId: string, title = 'Enable') =>
    change({ key: 'rls:public.todos', tableId: 'public.todos', connectionId, title });

  test("staging on one keeps the other's change", () => {
    const queue = stageSchemaChange([rls('a')], rls('b'));
    expect(queue).toEqual([rls('a'), rls('b')]);
    expect(stageSchemaChange(queue, rls('b', 'Disable'))).toEqual([rls('a'), rls('b', 'Disable')]);
    expect(stageSchemaChange(queue, rls('a', 'Disable'))).toEqual([rls('a', 'Disable'), rls('b')]);
  });

  test("discarding on one keeps the other's change", () => {
    const queue = [rls('a'), rls('b')];
    expect(removeSchemaChange(queue, 'rls:public.todos', 'b')).toEqual([rls('a')]);
    expect(removeSchemaChange(queue, 'rls:public.todos', 'a')).toEqual([rls('b')]);
    expect(removeSchemaChange(queue, 'rls:public.todos', 'c')).toEqual(queue);
  });
});

test('deleting connections drops their staged schema changes only', () => {
  const queue = ['a', 'b', 'c'].map((connectionId) => change({ connectionId }));
  expect(dropConnectionsSchemaChanges(queue, ['a', 'b'])).toEqual([queue[2]]);
});

describe('sendInOrder', () => {
  const run = async (options: { failOn?: string; moveAfter?: string }) => {
    let here = true;
    const sent: string[] = [];
    const applied: string[] = [];
    const result = await sendInOrder(
      ['drop index a', 'drop index b', 'drop index c'],
      async (sql) => {
        sent.push(sql);
        if (sql === options.moveAfter) here = false;
        return sql === options.failOn ? 'boom' : null;
      },
      () => here,
      (sql) => applied.push(sql),
    );
    return { sent, applied, ...result };
  };

  test('sends every change on its own', async () => {
    const { sent, applied, failure, unsent } = await run({});
    expect(sent).toHaveLength(3);
    expect(applied).toEqual(sent);
    expect([failure, unsent]).toEqual([null, 0]);
  });

  test('sends nothing more once the connection may have moved', async () => {
    expect(await run({ moveAfter: 'drop index a' })).toEqual({
      sent: ['drop index a'],
      applied: ['drop index a'],
      failure: null,
      unsent: 2,
    });
  });

  test('stops at a failure', async () => {
    expect(await run({ failOn: 'drop index b' })).toEqual({
      sent: ['drop index a', 'drop index b'],
      applied: ['drop index a'],
      failure: 'boom',
      unsent: 0,
    });
  });

  test('counts what a failure leaves unsent once the connection may have moved', async () => {
    expect(await run({ failOn: 'drop index a', moveAfter: 'drop index a' })).toEqual({
      sent: ['drop index a'],
      applied: [],
      failure: 'boom',
      unsent: 2,
    });
  });
});
