import { describe, expect, test } from 'bun:test';
import type { IndexDefinition, TableSchema } from '../../../types';
import { createIndex, dropIndex, emptyIndexDraft, indexDraftFrom, planIndexChange } from './indexDdl';
import { emptyKeyDraft } from '../types';

const table = { schema: 'shop', name: 'users', columns: [], indexes: [] } as unknown as TableSchema;
const ctx = { table, tables: [table] };

describe('mysql index ddl', () => {
  test('emits prefix, descending, functional, invisible and inplace', () => {
    const draft = {
      ...emptyIndexDraft(table),
      name: 'users_email',
      method: 'btree',
      keys: [
        { kind: 'column' as const, value: 'email(20)', descending: true, nulls: 'default' as const, opclass: '', collation: '' },
        { kind: 'expression' as const, value: 'lower(email)', descending: false, nulls: 'default' as const, opclass: '', collation: '' },
      ],
      invisible: true,
      concurrently: true,
      comment: 'lookup',
    };
    const plan = createIndex(draft, ctx);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.statements[0]).toBe(
      "CREATE INDEX `users_email` ON `shop`.`users` (`email`(20) DESC, (lower(email))) USING BTREE INVISIBLE COMMENT 'lookup' ALGORITHM=INPLACE, LOCK=NONE;",
    );
    expect(plan.transactional).toBe(false);
  });

  test('rebuilds with one ALTER and drops the primary key separately', () => {
    const original = { name: 'users_org', type: 'BTREE', columns: ['organization_id'], isUnique: false, keys: [] } as IndexDefinition;
    const draft = {
      ...emptyIndexDraft(table),
      name: 'users_org',
      keys: [{ kind: 'column' as const, value: 'organization_id', descending: false, nulls: 'default' as const, opclass: '', collation: '' }, { kind: 'column' as const, value: 'email', descending: false, nulls: 'default' as const, opclass: '', collation: '' }],
    };
    const plan = planIndexChange(original, draft, ctx);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.statements[0]).toContain('DROP INDEX `users_org`, ADD INDEX `users_org`');
    const dropped = dropIndex({ ...original, isPrimary: true, name: 'PRIMARY' }, table, { concurrently: false });
    expect(dropped.ok && dropped.statements[0]).toBe('ALTER TABLE `shop`.`users` DROP PRIMARY KEY;');
    const online = dropIndex(original, table, { concurrently: true });
    expect(online.ok && online.statements[0]).toBe(
      'DROP INDEX `users_org` ON `shop`.`users` ALGORITHM=INPLACE, LOCK=NONE;',
    );
  });

  const single = { name: 'i', type: 'BTREE', columns: ['email'], isUnique: false } as IndexDefinition;

  test('renames an index in place', () => {
    const plan = planIndexChange(single, { ...indexDraftFrom(single), name: 'j' }, ctx);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.statements).toEqual(['ALTER TABLE `shop`.`users` RENAME INDEX `i` TO `j`;']);
    expect(plan.mode).toBe('alter');
  });

  test('hides an index in place', () => {
    const plan = planIndexChange(single, { ...indexDraftFrom(single), invisible: true }, ctx);
    expect(plan.ok && plan.statements).toEqual(['ALTER TABLE `shop`.`users` ALTER INDEX `i` INVISIBLE;']);
  });

  test('an untouched index stages nothing', () => {
    const plan = planIndexChange(single, indexDraftFrom(single), ctx);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.mode).toBe('none');
    expect(plan.statements).toEqual([]);
  });

  test('rebuilds when only the direction of the second key changes', () => {
    const original = {
      ...single,
      columns: ['email', 'org'],
      keys: [
        { expression: 'email', isExpression: false, descending: false },
        { expression: 'org', isExpression: false, descending: false },
      ],
    } as IndexDefinition;
    const draft = indexDraftFrom(original);
    draft.keys[1].descending = true;
    const plan = planIndexChange(original, draft, ctx);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.statements).toEqual([
      'ALTER TABLE `shop`.`users` DROP INDEX `i`, ADD INDEX `i` (`email`, `org` DESC) USING BTREE;',
    ]);
    expect(plan.mode).toBe('recreate');
  });

  test('redefines the primary key in one ALTER', () => {
    const primary = { name: 'PRIMARY', type: 'BTREE', columns: ['id'], isUnique: true, isPrimary: true } as IndexDefinition;
    const draft = indexDraftFrom(primary);
    draft.keys.push({ ...draft.keys[0], value: 'org' });
    const plan = planIndexChange(primary, draft, ctx);
    expect(plan.ok && plan.statements).toEqual([
      'ALTER TABLE `shop`.`users` DROP PRIMARY KEY, ADD PRIMARY KEY (`id`, `org`);',
    ]);
  });

  test('creates a fulltext index without USING and refuses a unique one', () => {
    const draft = { ...emptyIndexDraft(table), name: 'i', method: 'fulltext', keys: [emptyKeyDraft('body')] };
    const plan = createIndex(draft, ctx);
    expect(plan.ok && plan.statements).toEqual(['CREATE FULLTEXT INDEX `i` ON `shop`.`users` (`body`);']);
    expect(createIndex({ ...draft, unique: true }, ctx).ok).toBe(false);
  });
});
