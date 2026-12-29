import { describe, expect, test } from 'bun:test';
import type { PendingModifications, TableSchema } from '../types';
import {
  armedKeyForConfirm,
  changeKey,
  changePart,
  pendingConfirmForCommand,
  countPendingChanges,
  emptyPending,
  flattenPending,
  formatCellValue,
  groupUpdateRows,
  hasPending,
  isSetColumnDefault,
  removeChange,
  sentUpdateRows,
  SET_COLUMN_DEFAULT,
  sqlForChange,
  sqlForDelete,
  sqlForInsert,
  sqlForUpdateRow,
  pendingSummary,
  rowStatementsForAll,
  stageCellUpdate,
  stageRowDeletes,
  unidentifiedRowTable,
  stageTableAction,
  type TablePendingBundle,
  tableActionCopy,
  withoutApplied,
} from './pendingChanges';
import { primaryKeyColumns, rowKeyOf, rowKeyText } from './rowKey';
import { applyAllScripts } from './schemaQueue';
import { rowStatementCount } from './pendingImport';
import { translatorFor } from '../i18n';

function table(name: string, extras: Partial<TableSchema> = {}): TableSchema {
  return {
    id: extras.id ?? `public.${name}`,
    name,
    schema: extras.schema ?? 'public',
    rowCount: 0,
    sizeMb: 0,
    tags: [],
    columns: extras.columns ?? [{ name: 'id', type: 'int4', isPrimary: true }],
    indexes: [],
    createdAt: '',
    updatedAt: '',
    ...extras,
  };
}

function bundle(extras: Partial<TablePendingBundle> = {}): TablePendingBundle {
  const users = table('users');
  return {
    tableId: users.id,
    table: users,
    tableName: users.name,
    schema: users.schema,
    inserts: [],
    updateRows: [],
    deletes: [],
    imports: [],
    ...extras,
  };
}

describe('emptyPending / hasPending', () => {
  test('starts empty and reports pending when any collection has items', () => {
    const empty = emptyPending();
    expect(hasPending(empty)).toBe(false);
    expect(hasPending({ ...empty, inserts: [{ tempId: 't1', data: {} }] })).toBe(true);
  });
});

describe('changeKey', () => {
  test('namespaces insert vs update vs delete', () => {
    expect(changeKey({ kind: 'insert', tableId: 'public.users', tempId: 'tmp_1' })).toBe(
      'insert:public.users:tmp_1'
    );
    expect(changeKey({ kind: 'update', tableId: 'public.users', rowId: '9' })).toBe(
      'update:public.users:9'
    );
    expect(changeKey({ kind: 'delete', tableId: 'public.users', rowId: '9' })).toBe(
      'delete:public.users:9'
    );
  });
});

describe('groupUpdateRows', () => {
  test('groups cells that share a primary key', () => {
    const grouped = groupUpdateRows([
      { rowId: 1, primaryKeyValue: 1, columnName: 'name', oldValue: 'A', newValue: "O'Brien" },
      { rowId: 1, primaryKeyValue: 1, columnName: 'email', oldValue: 'a', newValue: 'b' },
      { rowId: 2, primaryKeyValue: 2, columnName: 'name', oldValue: 'C', newValue: 'D' },
    ]);
    expect(grouped).toHaveLength(2);
    expect(grouped[0].cells).toHaveLength(2);
    expect(grouped[1].rowId).toBe('2');
  });
});

describe('flattenPending / countPendingChanges', () => {
  test('skips empty tables and counts grouped updates as one change', () => {
    const users = table('users');
    const bundles = flattenPending(
      {
        [users.id]: {
          updates: [
            { rowId: 1, primaryKeyValue: 1, columnName: 'name', oldValue: 'A', newValue: 'B' },
            { rowId: 1, primaryKeyValue: 1, columnName: 'bio', oldValue: '', newValue: 'x' },
          ],
          inserts: [{ tempId: 't1', data: { name: 'Ada' } }],
          deletes: [],
        },
        'public.empty': emptyPending(),
      },
      [users]
    );
    expect(bundles).toHaveLength(1);
    expect(bundles[0].updateRows).toHaveLength(1);
    expect(
      countPendingChanges({
        [users.id]: {
          updates: [
            { rowId: 1, primaryKeyValue: 1, columnName: 'name', oldValue: 'A', newValue: 'B' },
            { rowId: 1, primaryKeyValue: 1, columnName: 'bio', oldValue: '', newValue: 'x' },
          ],
          inserts: [{ tempId: 't1', data: { name: 'Ada' } }],
          deletes: [{ rowId: 2, primaryKeyValue: 2, rowData: {} }],
        },
      })
    ).toBe(3);
  });

  test('falls back to tableId and public schema when the table is missing', () => {
    const [orphan] = flattenPending(
      { mystery: { updates: [], inserts: [{ tempId: 't', data: { a: 1 } }], deletes: [] } },
      []
    );
    expect(orphan.tableName).toBe('mystery');
    expect(orphan.schema).toBe('public');
  });
});

describe('sqlForInsert', () => {
  test('emits DEFAULT VALUES when every field is null', () => {
    expect(
      sqlForInsert(bundle(), { tempId: 't1', data: { id: null, name: undefined } }, 'PostgreSQL')
    ).toBe('INSERT INTO "public"."users" DEFAULT VALUES;');
  });

  test('quotes identifiers and escapes string literals', () => {
    const odd = bundle({
      tableName: 'we"ird',
      schema: 'shop',
    });
    expect(
      sqlForInsert(odd, { tempId: 't1', data: { name: "O'Brien", active: true, n: 3 } }, 'PostgreSQL')
    ).toBe(`INSERT INTO "shop"."we""ird" ("name", "active", "n") VALUES ('O''Brien', TRUE, 3);`);
  });

  test('wraps an explicit identity value in IDENTITY_INSERT', () => {
    const users = bundle({
      schema: 'dbo',
      tableName: 'users',
      table: table('users', {
        schema: 'dbo',
        columns: [
          { name: 'id', type: 'int', isPrimary: true, identity: { seed: 1, increment: 1 } },
          { name: 'email', type: 'nvarchar' },
        ],
      }),
    });
    expect(sqlForInsert(users, { tempId: 't1', data: { id: 7, email: 'a@b' } }, 'SQLServer')).toBe(
      "SET IDENTITY_INSERT [dbo].[users] ON;\nINSERT INTO [dbo].[users] ([id], [email]) VALUES (7, N'a@b');\nSET IDENTITY_INSERT [dbo].[users] OFF;",
    );
  });
});

describe('sqlForUpdateRow / sqlForDelete', () => {
  test('updates and deletes by quoted primary key', () => {
    const users = bundle();
    expect(
      sqlForUpdateRow(users, {
        rowId: '1',
        primaryKeyValue: 1,
        cells: [{ rowId: 1, primaryKeyValue: 1, columnName: 'name', oldValue: 'A', newValue: "O'Brien" }],
      }, 'PostgreSQL')
    ).toBe(`UPDATE "public"."users" SET "name" = 'O''Brien' WHERE "id" = 1;`);
    expect(
      sqlForDelete(users, { rowId: 1, primaryKeyValue: 1, rowData: { id: 1 } }, 'PostgreSQL')
    ).toBe('DELETE FROM "public"."users" WHERE "id" = 1;');
  });

  test('JSON staged as text keeps every digit', () => {
    const cell = { rowId: 1, primaryKeyValue: 1, columnName: 'meta', oldValue: '{}', newValue: '{"id":9007199254740993}' };
    expect(sqlForUpdateRow(bundle(), { rowId: '1', primaryKeyValue: 1, cells: [cell] }, 'PostgreSQL')).toBe(
      `UPDATE "public"."users" SET "meta" = '{"id":9007199254740993}' WHERE "id" = 1;`,
    );
  });

  test('quotes an object value as a national literal on SQL Server', () => {
    const users = bundle({ schema: 'dbo', tableName: 'users' });
    expect(
      sqlForUpdateRow(
        users,
        {
          rowId: '1',
          primaryKeyValue: 1,
          cells: [
            {
              rowId: 1,
              primaryKeyValue: 1,
              columnName: 'meta',
              oldValue: null,
              newValue: { a: "O'Brien" },
            },
          ],
        },
        'SQLServer',
      ),
    ).toBe(`UPDATE [dbo].[users] SET [meta] = N'{"a":"O''Brien"}' WHERE [id] = 1;`);
  });

  test('emits DEFAULT instead of a quoted literal for the sentinel', () => {
    const users = bundle();
    expect(
      sqlForUpdateRow(users, {
        rowId: '1',
        primaryKeyValue: 1,
        cells: [
          {
            rowId: 1,
            primaryKeyValue: 1,
            columnName: 'role',
            oldValue: 'staff',
            newValue: SET_COLUMN_DEFAULT,
          },
        ],
      }, 'PostgreSQL')
    ).toBe('UPDATE "public"."users" SET "role" = DEFAULT WHERE "id" = 1;');
  });
});

describe('rows of a table with a composite key', () => {
  const items = table('order_items', {
    columns: [
      { name: 'order_id', type: 'int4', isPrimary: true },
      { name: 'product_id', type: 'int4', isPrimary: true },
      { name: 'qty', type: 'int4' },
    ],
  });
  const users = table('users', {
    columns: [
      { name: 'id', type: 'int4', isPrimary: true },
      { name: 'name', type: 'text' },
    ],
  });
  const rows = [
    { order_id: 1, product_id: 10, qty: 1 },
    { order_id: 1, product_id: 11, qty: 1 },
  ];
  const keyOf = (row: (typeof rows)[number]) => ({ order_id: row.order_id, product_id: row.product_id });
  const bundleOf = (pending: ReturnType<typeof emptyPending>) => flattenPending({ [items.id]: pending }, [items])[0];

  test.each([
    ['PostgreSQL', `UPDATE "public"."order_items" SET "qty" = '5' WHERE "order_id" = 1 AND "product_id" = 11;`],
    ['MySQL', "UPDATE `public`.`order_items` SET `qty` = '5' WHERE `order_id` = 1 AND `product_id` = 11;"],
    ['SQLServer', "UPDATE [public].[order_items] SET [qty] = N'5' WHERE [order_id] = 1 AND [product_id] = 11;"],
  ] as const)('an edit targets one row on %s', (dialect, sql) => {
    const pending = stageCellUpdate(emptyPending(), keyOf(rows[1]), 'qty', 1, '5');
    expect(rowStatementsForAll([bundleOf(pending)], dialect)).toBe(sql);
  });

  test.each([
    ['PostgreSQL', 'DELETE FROM "public"."order_items" WHERE "order_id" = 1 AND "product_id" = 11;'],
    ['MySQL', 'DELETE FROM `public`.`order_items` WHERE `order_id` = 1 AND `product_id` = 11;'],
    ['SQLServer', 'DELETE FROM [public].[order_items] WHERE [order_id] = 1 AND [product_id] = 11;'],
  ] as const)('a delete targets one row on %s', (dialect, sql) => {
    const pending = stageRowDeletes(emptyPending(), items, [keyOf(rows[1])], rows);
    expect(pending.deletes[0].rowData).toEqual(rows[1]);
    expect(rowStatementsForAll([bundleOf(pending)], dialect)).toBe(sql);
  });

  test('editing a key column finds the row by its original key', () => {
    let pending = stageCellUpdate(emptyPending(), keyOf(rows[0]), 'product_id', 10, '99');
    pending = stageCellUpdate(pending, keyOf(rows[0]), 'qty', 1, '5');
    expect(rowStatementsForAll([bundleOf(pending)], 'PostgreSQL')).toBe(
      `UPDATE "public"."order_items" SET "product_id" = '99', "qty" = '5' WHERE "order_id" = 1 AND "product_id" = 10;`,
    );
  });

  test('a deleted row sends no edit, so a changed key cannot hide it from the DELETE', () => {
    let pending = stageCellUpdate(emptyPending(), keyOf(rows[0]), 'product_id', 10, '99');
    pending = stageCellUpdate(pending, keyOf(rows[1]), 'qty', 1, '5');
    pending = stageRowDeletes(pending, items, [keyOf(rows[0])], rows);
    const sql = rowStatementsForAll([bundleOf(pending)], 'PostgreSQL');
    expect(sql.split('\n')).toEqual([
      `UPDATE "public"."order_items" SET "qty" = '5' WHERE "order_id" = 1 AND "product_id" = 11;`,
      'DELETE FROM "public"."order_items" WHERE "order_id" = 1 AND "product_id" = 10;',
    ]);
    expect(rowStatementCount([bundleOf(pending)], 'PostgreSQL')).toBe(2);
  });

  test.each([
    ['one-column', users, [{ id: 5, name: 'a' }, { id: 6, name: 'b' }], 'id', 'UPDATE "public"."users" SET "name" = \'c\' WHERE "id" = 6;'],
    [
      'composite',
      items,
      rows,
      'product_id',
      `UPDATE "public"."order_items" SET "qty" = 'c' WHERE "order_id" = 1 AND "product_id" = 11;`,
    ],
  ] as const)('deleting an edited row leaves one change, with a %s key', (_, owner, stored, keyColumn, otherEdit) => {
    const [gone, kept] = stored.map((row) => rowKeyOf(primaryKeyColumns(owner), row));
    const other = owner === users ? 'name' : 'qty';
    const edited = stageCellUpdate(
      stageCellUpdate(emptyPending(), gone, keyColumn, 5, '50'),
      kept,
      other,
      'b',
      'c',
    );
    const pending = stageRowDeletes(edited, owner, [gone], [...stored]);
    const bundleFor = (mods: PendingModifications) => flattenPending({ [owner.id]: mods }, [owner])[0];
    const remove = { kind: 'delete', tableId: owner.id, rowId: rowKeyText(gone) } as const;

    expect(countPendingChanges({ [owner.id]: edited })).toBe(2);
    expect(countPendingChanges({ [owner.id]: pending })).toBe(2);
    expect(sentUpdateRows(bundleFor(pending)).map((row) => row.primaryKeyValue)).toEqual([kept]);

    // The edited key is one the server may give to another row, so no UPDATE for it may outlive the DELETE.
    const left = withoutApplied({ [owner.id]: pending }, { [owner.id]: changePart(pending, remove) });
    expect(rowStatementsForAll(flattenPending(left, [owner]), 'PostgreSQL')).toBe(otherEdit);

    const restored = removeChange(pending, remove);
    expect(restored).toEqual(edited);
    expect(countPendingChanges({ [owner.id]: restored })).toBe(2);
    expect(sentUpdateRows(bundleFor(restored)).map((row) => row.primaryKeyValue)).toEqual([gone, kept]);
  });

  test('changes to rows that share a key column stay separate', () => {
    let pending = stageCellUpdate(emptyPending(), keyOf(rows[0]), 'qty', 1, '5');
    pending = stageCellUpdate(pending, keyOf(rows[1]), 'qty', 1, '6');
    pending = stageCellUpdate(pending, keyOf(rows[1]), 'qty', 1, '7');
    pending = stageRowDeletes(pending, items, rows.map(keyOf), rows);
    pending = stageRowDeletes(pending, items, rows.map(keyOf), rows);
    expect(pending.updates.map((cell) => cell.newValue)).toEqual(['5', '7']);
    expect(pending.deletes).toHaveLength(2);

    const bundle = bundleOf(pending);
    expect(bundle.updateRows).toHaveLength(2);
    const update = { kind: 'update', tableId: items.id, rowId: bundle.updateRows[1].rowId } as const;
    const remove = { kind: 'delete', tableId: items.id, rowId: String(bundle.deletes[1].rowId) } as const;
    expect(sqlForChange(bundle, update, 'PostgreSQL')).toContain('"product_id" = 11;');
    expect(sqlForChange(bundle, remove, 'PostgreSQL')).toContain('"product_id" = 11;');

    const sent = changePart(pending, update);
    expect(sent.updates.map((cell) => cell.newValue)).toEqual(['7']);
    expect(changePart(pending, remove).deletes).toEqual([pending.deletes[1]]);
    expect(removeChange(pending, update).updates).toEqual([pending.updates[0]]);
    expect(removeChange(pending, remove).deletes).toEqual([pending.deletes[0]]);

    const left = withoutApplied(
      { [items.id]: pending },
      { [items.id]: { ...sent, deletes: [pending.deletes[1]] } },
    )[items.id];
    expect(left.updates).toEqual([pending.updates[0]]);
    expect(left.deletes).toEqual([pending.deletes[0]]);
  });
});

describe('rows that cannot be identified', () => {
  const log = table('log', { columns: [{ name: 'id', type: 'int4' }, { name: 'note', type: 'text' }] });

  test('no statement is written for a table without a primary key', () => {
    const pending = stageRowDeletes(stageCellUpdate(emptyPending(), 1, 'note', 'a', 'b'), log, [1], [{ id: 1 }]);
    const [bundle] = flattenPending({ [log.id]: pending }, [log]);
    expect(sqlForUpdateRow(bundle, bundle.updateRows[0], 'PostgreSQL')).toBe('');
    expect(sqlForDelete(bundle, bundle.deletes[0], 'PostgreSQL')).toBe('');
    expect(applyAllScripts(rowStatementsForAll([bundle], 'PostgreSQL'), [], { dialect: 'PostgreSQL' })).toEqual([]);
    expect(unidentifiedRowTable([bundle])).toBe('public.log');
  });

  test('a table that is gone from the schema is reported too', () => {
    const [orphan] = flattenPending({ gone: stageCellUpdate(emptyPending(), 1, 'note', 'a', 'b') }, []);
    expect(unidentifiedRowTable([orphan])).toBe('public.gone');
  });

  test('inserts and identified rows are fine', () => {
    const users = table('users');
    const [ok] = flattenPending(
      { [users.id]: { ...stageCellUpdate(emptyPending(), 1, 'name', 'a', 'b'), inserts: [{ tempId: 't', data: {} }] } },
      [users],
    );
    const [insert] = flattenPending({ [log.id]: { ...emptyPending(), inserts: [{ tempId: 't', data: {} }] } }, [log]);
    expect(unidentifiedRowTable([ok, insert])).toBeNull();
  });
});

describe('sqlForChange and the apply script', () => {
  test('looks up a change and wraps the batch in a transaction', () => {
    const users = bundle({
      inserts: [{ tempId: 't1', data: { name: 'Ada' } }],
      updateRows: [
        {
          rowId: '2',
          primaryKeyValue: 2,
          cells: [{ rowId: 2, primaryKeyValue: 2, columnName: 'name', oldValue: 'B', newValue: 'C' }],
        },
      ],
      deletes: [{ rowId: 3, primaryKeyValue: 3, rowData: {} }],
    });
    expect(sqlForChange(users, { kind: 'insert', tableId: users.tableId, tempId: 'missing' }, 'PostgreSQL')).toBeNull();
    expect(sqlForChange(users, { kind: 'insert', tableId: users.tableId, tempId: 't1' }, 'PostgreSQL')).toContain(
      'INSERT INTO'
    );
    expect(rowStatementsForAll([users], 'PostgreSQL').split('\n')).toHaveLength(3);
    expect(applyAllScripts(rowStatementsForAll([users], 'PostgreSQL'), [], { dialect: 'PostgreSQL' })).toEqual([
      [
        'BEGIN;',
        `INSERT INTO "public"."users" ("name") VALUES ('Ada');`,
        `UPDATE "public"."users" SET "name" = 'C' WHERE "id" = 2;`,
        `DELETE FROM "public"."users" WHERE "id" = 3;`,
        'COMMIT;',
      ].join('\n'),
    ]);
    expect(applyAllScripts(rowStatementsForAll([], 'PostgreSQL'), [], { dialect: 'PostgreSQL' })).toEqual([]);
  });
});

describe('removeChange', () => {
  test('drops the matching insert, update cells, or delete', () => {
    const pending = {
      inserts: [{ tempId: 't1', data: { a: 1 } }, { tempId: 't2', data: { a: 2 } }],
      updates: [
        { rowId: 1, primaryKeyValue: 1, columnName: 'n', oldValue: 'a', newValue: 'b' },
        { rowId: 2, primaryKeyValue: 2, columnName: 'n', oldValue: 'c', newValue: 'd' },
      ],
      deletes: [{ rowId: 9, primaryKeyValue: 9, rowData: {} }],
    };
    expect(
      removeChange(pending, { kind: 'insert', tableId: 't', tempId: 't1' }).inserts.map((row) => row.tempId)
    ).toEqual(['t2']);
    expect(
      removeChange(pending, { kind: 'update', tableId: 't', rowId: '1' }).updates
    ).toHaveLength(1);
    expect(removeChange(pending, { kind: 'delete', tableId: 't', rowId: '9' }).deletes).toEqual([]);
  });

  test('a removed update drops its document snapshot', () => {
    const pending = {
      inserts: [],
      updates: [
        { rowId: 'a', primaryKeyValue: 'a', columnName: 'n', oldValue: 1, newValue: 2 },
        { rowId: 'b', primaryKeyValue: 'b', columnName: 'n', oldValue: 1, newValue: 2 },
      ],
      deletes: [],
      documentOriginals: { a: { t: 'null' as const }, b: { t: 'null' as const } },
    };
    const next = removeChange(pending, { kind: 'update', tableId: 't', rowId: 'a' });
    expect(Object.keys(next.documentOriginals ?? {})).toEqual(['b']);
  });
});

describe('formatCellValue', () => {
  test('renders null, bool, objects, and truncates long text', () => {
    expect(formatCellValue(null)).toBe('NULL');
    expect(formatCellValue(true)).toBe('TRUE');
    expect(formatCellValue({ a: 1 })).toBe('{"a":1}');
    expect(formatCellValue('x'.repeat(90))).toBe(`${'x'.repeat(77)}…`);
  });

  test('renders the column-default sentinel as DEFAULT', () => {
    expect(isSetColumnDefault(SET_COLUMN_DEFAULT)).toBe(true);
    expect(isSetColumnDefault(null)).toBe(false);
    expect(formatCellValue(SET_COLUMN_DEFAULT)).toBe('DEFAULT');
  });
});

describe('tableAction pending', () => {
  test('hasPending and countPendingChanges treat truncate/drop as one change', () => {
    const users = table('users');
    expect(hasPending({ ...emptyPending(), tableAction: 'truncate' })).toBe(true);
    expect(
      countPendingChanges({
        [users.id]: { ...emptyPending(), tableAction: 'drop' },
      })
    ).toBe(1);
    expect(
      changeKey({ kind: 'truncate', tableId: users.id })
    ).toBe('truncate:public.users');
    expect(changeKey({ kind: 'drop', tableId: users.id })).toBe('drop:public.users');
  });

  test('stageTableAction clears row DML and keeps a single table action', () => {
    const staged = stageTableAction(
      {
        inserts: [{ tempId: 't1', data: { a: 1 } }],
        updates: [{ rowId: 1, primaryKeyValue: 1, columnName: 'n', oldValue: 'a', newValue: 'b' }],
        deletes: [{ rowId: 9, primaryKeyValue: 9, rowData: {} }],
        tableAction: null,
      },
      'truncate'
    );
    expect(staged).toEqual({
      inserts: [],
      updates: [],
      deletes: [],
      tableAction: 'truncate',
    });
    expect(stageTableAction(staged, 'drop').tableAction).toBe('drop');
  });

  test('flattenPending includes tableAction and sql builders quote identifiers', () => {
    const users = table('users');
    const [found] = flattenPending(
      { [users.id]: { ...emptyPending(), tableAction: 'truncate' } },
      [users]
    );
    expect(found.tableAction).toBe('truncate');
    expect(
      sqlForChange(found, { kind: 'truncate', tableId: users.id }, 'PostgreSQL')
    ).toBe('TRUNCATE TABLE "public"."users";');
    expect(
      sqlForChange(found, { kind: 'drop', tableId: users.id }, 'PostgreSQL')
    ).toBeNull();

    const dropBundle = bundle({ tableAction: 'drop', schema: 'shop', tableName: 'we"ird' });
    expect(sqlForChange(dropBundle, { kind: 'drop', tableId: dropBundle.tableId }, 'PostgreSQL')).toBe(
      'DROP TABLE "shop"."we""ird";'
    );
    expect(rowStatementsForAll([dropBundle], 'PostgreSQL')).toBe('DROP TABLE "shop"."we""ird";');
  });

  test('removeChange clears tableAction', () => {
    const pending = { ...emptyPending(), tableAction: 'drop' as const };
    expect(removeChange(pending, { kind: 'drop', tableId: 't' }).tableAction).toBeNull();
    expect(
      removeChange(
        { ...emptyPending(), tableAction: 'truncate' },
        { kind: 'truncate', tableId: 't' }
      ).tableAction
    ).toBeNull();
  });
});

describe('menu confirmations', () => {
  test('commit and discard menu commands map to the drawer confirmation they arm', () => {
    expect(pendingConfirmForCommand('query.commit')).toBe('commit');
    expect(pendingConfirmForCommand('query.discard')).toBe('discard');
    expect(pendingConfirmForCommand('query.review')).toBeNull();
    expect(pendingConfirmForCommand('file.export')).toBeNull();
  });

  test('a confirmation arms the matching drawer footer button', () => {
    expect(armedKeyForConfirm('commit')).toBe('approve-all');
    expect(armedKeyForConfirm('discard')).toBe('cancel-all');
    expect(armedKeyForConfirm(null)).toBeNull();
    expect(armedKeyForConfirm(undefined)).toBeNull();
  });
});

describe('tableActionCopy', () => {
  test('names the table and its rows by default', () => {
    expect(tableActionCopy('drop')).toEqual({
      group: 'Drop table',
      title: 'Delete table',
      detail: 'Permanently drop the table and all of its data.',
    });
    expect(tableActionCopy('truncate').detail).toBe('Remove all rows. The table structure is kept.');
  });

  test('uses the engine nouns for a collection', () => {
    const nouns = { container: 'Collection', records: 'Documents' };
    expect(tableActionCopy('drop', nouns)).toEqual({
      group: 'Drop collection',
      title: 'Delete collection',
      detail: 'Permanently drop the collection and all of its data.',
    });
    expect(tableActionCopy('truncate', nouns)).toEqual({
      group: 'Empty collection',
      title: 'Empty collection',
      detail: 'Remove all documents. The collection structure is kept.',
    });
  });
});

describe('tableActionCopy localized', () => {
  test('relational and generic wording', () => {
    const pt = translatorFor('pt-BR').t;
    expect(tableActionCopy('drop', undefined, pt)).toEqual({
      group: 'Excluir tabela',
      title: 'Excluir tabela',
      detail: 'Exclui a tabela e todos os seus dados de forma permanente.',
    });
    expect(tableActionCopy('drop', { container: 'Collection', records: 'Documents' }, pt)).toEqual({
      group: 'Excluir coleção',
      title: 'Excluir coleção',
      detail: 'Exclui a coleção e todos os seus dados de forma permanente.',
    });
    expect(tableActionCopy('truncate', { container: 'Collection', records: 'Documents' }, translatorFor('es').t).detail).toBe(
      'Quita todos los documentos. La estructura de la colección se conserva.'
    );
  });
});

describe('pendingSummary', () => {
  test('English wording', () => {
    expect(pendingSummary(0, translatorFor('en').t)).toBe('Nothing staged');
    expect(pendingSummary(1, translatorFor('en').t)).toBe('1 change waiting for review');
    expect(pendingSummary(3, translatorFor('en').t)).toBe('3 changes waiting for review');
  });

  test('Spanish says cambios pendientes', () => {
    const es = translatorFor('es').t;
    expect(pendingSummary(3, es)).toContain('cambios pendientes');
    expect(pendingSummary(1, es)).toContain('cambio pendiente');
  });

  test('English counts stay ungrouped, as the old template printed them', () => {
    expect(pendingSummary(1234, translatorFor('en').t)).toBe('1234 changes waiting for review');
  });
});

describe('changes staged while an apply is running', () => {
  const cell = (pk: number, columnName: string, newValue: unknown) => ({
    rowId: String(pk), primaryKeyValue: pk, columnName, oldValue: 'old', newValue,
  });
  const gone = (pk: number) => ({ rowId: pk, primaryKeyValue: pk, rowData: {} });
  const applied = {
    ...emptyPending(),
    updates: [cell(1, 'name', 'Ada'), cell(1, 'city', 'Rome')],
    inserts: [{ tempId: 't1', data: { name: 'Bo' } }],
    deletes: [gone(5)],
  };

  test('everything applied is cleared', () => {
    expect(withoutApplied({ orders: applied }, { orders: applied })).toEqual({});
  });

  test('new edits, inserts, deletes and tables stay', () => {
    const current = {
      orders: {
        ...applied,
        updates: [...applied.updates, cell(2, 'name', 'Cy')],
        inserts: [...applied.inserts, { tempId: 't2', data: {} }],
        deletes: [...applied.deletes, gone(6)],
      },
      users: { ...emptyPending(), deletes: [gone(9)] },
    };
    expect(withoutApplied(current, { orders: applied })).toEqual({
      orders: { ...emptyPending(), updates: [cell(2, 'name', 'Cy')], inserts: [{ tempId: 't2', data: {} }], deletes: [gone(6)] },
      users: current.users,
    });
  });

  test('a cell edited again keeps its newer value', () => {
    const current = { orders: { ...applied, updates: [cell(1, 'name', 'Grace'), applied.updates[1]] } };
    expect(withoutApplied(current, { orders: applied }).orders.updates).toEqual([cell(1, 'name', 'Grace')]);
  });

  test('a drop staged over applied edits stays', () => {
    const current = { orders: stageTableAction(applied, 'drop') };
    expect(withoutApplied(current, { orders: applied })).toEqual(current);
  });

  test('an applied empty keeps later inserts, an applied drop leaves nothing', () => {
    const late = { inserts: [{ tempId: 't9', data: {} }] };
    const emptied = stageTableAction(emptyPending(), 'truncate');
    expect(withoutApplied({ orders: { ...emptied, ...late } }, { orders: emptied })).toEqual({
      orders: { ...emptyPending(), ...late },
    });
    const dropped = stageTableAction(emptyPending(), 'drop');
    expect(withoutApplied({ orders: { ...dropped, ...late } }, { orders: dropped })).toEqual({});
  });

  test('approving one change clears only that change as it was sent', () => {
    const sent = changePart(applied, { kind: 'update', tableId: 'orders', rowId: '1' });
    expect(sent).toEqual({ ...emptyPending(), updates: applied.updates });
    const current = { orders: { ...applied, updates: [...applied.updates, cell(1, 'zip', '00100')] } };
    expect(withoutApplied(current, { orders: sent })).toEqual({
      orders: { ...applied, updates: [cell(1, 'zip', '00100')] },
    });
    expect(changePart(applied, { kind: 'insert', tableId: 'orders', tempId: 't1' }).inserts).toHaveLength(1);
    expect(changePart(applied, { kind: 'delete', tableId: 'orders', rowId: '5' }).deletes).toHaveLength(1);
    expect(changePart(stageTableAction(applied, 'drop'), { kind: 'drop', tableId: 'orders' }).tableAction).toBe('drop');
  });
});
