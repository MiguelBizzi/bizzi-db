import { describe, expect, test } from 'bun:test';
import type { DatabaseDialect, PendingImport, PendingModifications, QueryErrorInfo, TableSchema } from '../types';
import {
  changeKey,
  changePart,
  countPendingChanges,
  emptyPending,
  flattenPending,
  hasPending,
  previewForAll,
  previewForChange,
  removeChange,
  rowStatementsForAll,
  sqlForChange,
  stageCellUpdate,
  stageTableAction,
  withoutApplied,
  type TablePendingBundle,
} from './pendingChanges';
import { applyAllScripts } from './schemaQueue';
import { documentChangePreview, documentScriptPreview } from './document/documentPlan';
import {
  committedBeforeFailure,
  committedNote,
  emptyDiscardsImport,
  unconfirmedImportNote,
  echoLimitFor,
  emptyOutlivesImport,
  importPreviewSql,
  rowStatementCount,
  sqlForImport,
  importStager,
  stageImport,
} from './pendingImport';
import { appliedSummary, rowStatementResults } from './statementOutcome';

const INSERT = 'INSERT INTO "public"."t" ("a") VALUES\n';

function table(name: string, schema = 'public'): TableSchema {
  return {
    id: `${schema}.${name}`,
    name,
    schema,
    rowCount: 0,
    sizeMb: 0,
    tags: [],
    columns: [{ name: 'id', type: 'int', isPrimary: true }],
    indexes: [],
    createdAt: '',
    updatedAt: '',
  };
}

const t = table('t');

function item(extras: Partial<PendingImport> = {}, statements = [`${INSERT}('1');`, `${INSERT}('2');`]): PendingImport {
  return {
    id: 'i1',
    fileName: 'customers.csv',
    rowCount: statements.length,
    columns: ['a'],
    sample: [{ a: '1' }],
    payload: { kind: 'sql', statements, identityInsert: false },
    ...extras,
  };
}

const documents = item({ id: 'd1', payload: { kind: 'documents', documents: ['{}'] } });

const insertOf = (name: string): PendingModifications => ({
  ...emptyPending(),
  inserts: [{ tempId: name, data: { name } }],
});

const bundlesOf = (pending: Record<string, PendingModifications>, tables = [t]) => flattenPending(pending, tables);
const bundleOf = (pending: PendingModifications): TablePendingBundle => bundlesOf({ [t.id]: pending })[0];
const applyScript = (bundles: TablePendingBundle[], dialect: DatabaseDialect) =>
  applyAllScripts(rowStatementsForAll(bundles, dialect), [], { dialect }).join('\n');

describe('an import counts as one change', () => {
  const staged = stageImport(stageImport(emptyPending(), item()), item({ id: 'i2' }));
  const ref = { kind: 'import', tableId: t.id, importId: 'i1' } as const;

  test('in every staging function', () => {
    expect(hasPending(staged)).toBe(true);
    expect(countPendingChanges({ [t.id]: staged })).toBe(2);
    expect(bundleOf(staged).imports.map((entry) => entry.id)).toEqual(['i1', 'i2']);
    expect(changeKey(ref)).toBe('import:public.t:i1');
    expect(removeChange(staged, ref).imports?.map((entry) => entry.id)).toEqual(['i2']);
    expect(hasPending(removeChange(removeChange(staged, ref), { ...ref, importId: 'i2' }))).toBe(false);
    expect(changePart(staged, ref)).toEqual({ ...emptyPending(), imports: [item()] });
  });

  test('applying one keeps an import staged since', () => {
    const sent = { [t.id]: changePart(staged, ref) };
    expect(withoutApplied({ [t.id]: staged }, sent)[t.id].imports?.map((entry) => entry.id)).toEqual(['i2']);
    expect(withoutApplied({ [t.id]: staged }, { [t.id]: staged })).toEqual({});
    const emptied = { ...staged, tableAction: 'truncate' as const };
    const truncate = changePart(emptied, { kind: 'truncate', tableId: t.id });
    expect(withoutApplied({ [t.id]: emptied }, { [t.id]: truncate })[t.id].imports).toHaveLength(2);
  });

  test('pending changes without the field keep working', () => {
    const pending = stageCellUpdate(emptyPending(), 1, 'a', 'x', 'y');
    expect('imports' in pending).toBe(false);
    expect(bundleOf(pending).imports).toEqual([]);
    expect(countPendingChanges({ [t.id]: pending })).toBe(1);
    expect(withoutApplied({ [t.id]: pending }, { [t.id]: pending })).toEqual({});
  });
});

describe('staging', () => {
  test('staging empty or drop discards earlier imports', () => {
    const staged = stageImport(emptyPending(), item());
    expect(stageTableAction(staged, 'truncate').imports ?? []).toEqual([]);
    expect(stageTableAction(staged, 'drop').imports ?? []).toEqual([]);
  });

  test('stageImport refuses a staged drop', () => {
    expect(() => stageImport(stageTableAction(emptyPending(), 'drop'), item())).toThrow();
    expect(stageImport(stageTableAction(emptyPending(), 'truncate'), item()).tableAction).toBe('truncate');
  });
});

describe('import SQL', () => {
  const emptied = stageImport(stageTableAction(emptyPending(), 'truncate'), item());

  test('emptying runs before the import', () => {
    expect(rowStatementsForAll([bundleOf(emptied)], 'PostgreSQL')).toBe(
      `TRUNCATE TABLE "public"."t";\n${INSERT}('1');\n${INSERT}('2');`,
    );
  });

  test('an engine whose TRUNCATE commits opens a new transaction after it', () => {
    expect(applyScript(bundlesOf({ [t.id]: emptied }), 'MySQL')).toBe(
      `BEGIN;\nTRUNCATE TABLE \`public\`.\`t\`;\nBEGIN;\n${INSERT}('1');\n${INSERT}('2');\nCOMMIT;`,
    );
    expect(applyScript(bundlesOf({ [t.id]: emptied }), 'PostgreSQL').match(/BEGIN;/g)).toHaveLength(1);
    expect(rowStatementsForAll([bundleOf(stageTableAction(emptyPending(), 'truncate'))], 'MySQL')).not.toContain('BEGIN');
  });

  test('empties run first and drops last around an import when DDL commits', () => {
    const [u, w] = [table('u'), table('w')];
    const bundles = bundlesOf(
      {
        [w.id]: stageTableAction(emptyPending(), 'drop'),
        [t.id]: stageImport(insertOf('Ada'), item()),
        [u.id]: stageTableAction(emptyPending(), 'truncate'),
      },
      [t, u, w],
    );
    expect(applyScript(bundles, 'MySQL').split('\n')).toEqual([
      'BEGIN;',
      'TRUNCATE TABLE `public`.`u`;',
      'BEGIN;',
      "INSERT INTO `public`.`t` (`name`) VALUES ('Ada');",
      ...`${INSERT}('1');\n${INSERT}('2');`.split('\n'),
      'DROP TABLE `public`.`w`;',
      'COMMIT;',
    ]);
    expect(rowStatementCount(bundles, 'MySQL')).toBe(6);
    expect(rowStatementsForAll(bundles, 'PostgreSQL')).toEndWith('TRUNCATE TABLE "public"."u";');
    expect(rowStatementsForAll(bundles, 'PostgreSQL')).toStartWith('DROP TABLE "public"."w";');
  });

  test('a drop with an import needs no second transaction', () => {
    const u = table('u');
    const bundles = bundlesOf(
      { [u.id]: stageTableAction(emptyPending(), 'drop'), [t.id]: stageImport(emptyPending(), item()) },
      [t, u],
    );
    expect(applyScript(bundles, 'MySQL')).toBe(
      `BEGIN;\n${INSERT}('1');\n${INSERT}('2');\nDROP TABLE \`public\`.\`u\`;\nCOMMIT;`,
    );
  });

  test.each(['drop', 'truncate'] as const)('without an import, a %s keeps its place among row edits', (action) => {
    const [u, w] = [table('u'), table('w')];
    const bundles = bundlesOf(
      {
        [t.id]: insertOf('Ada'),
        [u.id]: { ...insertOf('Bob'), tableAction: action },
        [w.id]: stageCellUpdate(emptyPending(), 1, 'name', 'a', 'b'),
      },
      [t, u, w],
    );
    const verb = action === 'drop' ? 'DROP' : 'TRUNCATE';
    expect(applyScript(bundles, 'MySQL')).toBe(
      [
        'BEGIN;',
        "INSERT INTO `public`.`t` (`name`) VALUES ('Ada');",
        "INSERT INTO `public`.`u` (`name`) VALUES ('Bob');",
        `${verb} TABLE \`public\`.\`u\`;`,
        "UPDATE `public`.`w` SET `name` = 'b' WHERE `id` = 1;",
        'COMMIT;',
      ].join('\n'),
    );
    expect(applyScript(bundles, 'PostgreSQL')).toBe(
      [
        'BEGIN;',
        `INSERT INTO "public"."t" ("name") VALUES ('Ada');`,
        `INSERT INTO "public"."u" ("name") VALUES ('Bob');`,
        `${verb} TABLE "public"."u";`,
        `UPDATE "public"."w" SET "name" = 'b' WHERE "id" = 1;`,
        'COMMIT;',
      ].join('\n'),
    );
    expect(applyScript(bundles, 'SQLServer')).toBe(
      [
        'SET XACT_ABORT ON;',
        'BEGIN TRANSACTION;',
        'GO',
        "INSERT INTO [public].[t] ([name]) VALUES (N'Ada');",
        "INSERT INTO [public].[u] ([name]) VALUES (N'Bob');",
        `${verb} TABLE [public].[u];`,
        "UPDATE [public].[w] SET [name] = N'b' WHERE [id] = 1;",
        'GO',
        'COMMIT TRANSACTION;',
      ].join('\n'),
    );
    expect(rowStatementCount(bundles, 'MySQL')).toBe(4);
  });

  test('sqlForChange wraps one import in a transaction', () => {
    const ref = { kind: 'import', tableId: t.id, importId: 'i1' } as const;
    expect(sqlForChange(bundleOf(emptied), ref, 'PostgreSQL')).toBe(`BEGIN;\n${INSERT}('1');\n${INSERT}('2');\nCOMMIT;`);
    expect(sqlForChange(bundleOf(emptied), { ...ref, importId: 'gone' }, 'PostgreSQL')).toBeNull();
  });

  test('identity import is wrapped once', () => {
    const wrapped = item({
      payload: { kind: 'sql', statements: ['INSERT 1;', 'INSERT 2;'], identityInsert: true },
    });
    const bundle = bundleOf(stageImport(emptyPending(), wrapped));
    expect(sqlForImport(bundle, wrapped, 'SQLServer')).toBe(
      [
        'SET IDENTITY_INSERT [public].[t] ON;',
        'INSERT 1;',
        'INSERT 2;',
        'SET IDENTITY_INSERT [public].[t] OFF;',
      ].join('\nGO\n'),
    );
  });

  test('documents are left out of the SQL', () => {
    const pending = stageImport(emptyPending(), documents);
    const ref = { kind: 'import', tableId: t.id, importId: 'd1' } as const;
    expect(applyScript(bundlesOf({ [t.id]: pending }), 'PostgreSQL')).toBe('');
    expect(sqlForChange(bundleOf(pending), ref, 'PostgreSQL')).toBeNull();
    expect(importPreviewSql(bundleOf(pending), documents, 'PostgreSQL')).toBe('');
    expect(rowStatementCount(bundlesOf({ [t.id]: pending }), 'PostgreSQL')).toBe(0);
  });
});

describe('importPreviewSql', () => {
  const preview = (entry: PendingImport, dialect: DatabaseDialect = 'PostgreSQL') =>
    importPreviewSql(bundleOf(stageImport(emptyPending(), entry)), entry, dialect);
  const rows = (count: number) => Array.from({ length: count }, (_, i) => `('${i}')`);

  test('preview shows 20 rows and says how many are left', () => {
    const sql = preview(item({ rowCount: 100_000 }, [`${INSERT}${rows(500).join(',\n')};`]));
    expect(sql).toBe(`${INSERT}${rows(20).join(',\n')};\n-- 99,980 more rows from customers.csv`);
    expect(preview(item({ rowCount: 21 }, [`${INSERT}${rows(21).join(',\n')};`]))).toEndWith(
      '-- 1 more row from customers.csv',
    );
  });

  test('a short import is shown whole, with no count', () => {
    const statement = `${INSERT}${rows(20).join(',\n')};`;
    expect(preview(item({ rowCount: 20 }, [statement]))).toBe(statement);
  });

  test('a line break in a file name cannot end the comment', () => {
    const sql = preview(item({ rowCount: 30, fileName: 'a\r\nDROP TABLE t;\n\u2028b.csv' }));
    expect(sql.split(/[\r\n\u2028]/).at(-1)).toBe('-- 29 more rows from a DROP TABLE t; b.csv');
  });

  test('separators inside values and names do not end a row', () => {
    const header = 'INSERT INTO "public"."t" ("it\'s,\n(""x""") VALUES\n';
    const statement = `${header}('a,\n(''b'';'),\n('c;');`;
    expect(preview(item({ rowCount: 2 }, [statement]))).toBe(statement);
    const bracket = "INSERT INTO [dbo].[t] ([it's ]] x]) VALUES\n(N'a,\n('),\n(N'b');";
    expect(preview(item({ rowCount: 2 }, [bracket]), 'SQLServer')).toBe(bracket);
  });

  test('long rows are cut short', () => {
    const long = `('${'x'.repeat(15_000)}')`;
    const two = preview(item({ rowCount: 3 }, [`${INSERT}${[long, long, long].join(',\n')};`]));
    expect(two).toBe(`${INSERT}${long};\n-- 2 more rows from customers.csv`);
    const huge = preview(item({ rowCount: 2 }, [`${INSERT}('${'x'.repeat(900_000)}'),\n('b');`]));
    expect(huge.length).toBeLessThan(21_000);
    expect(huge).toEndWith('…\n-- 1 more row from customers.csv');
    const wide = `INSERT INTO t (${'"c", '.repeat(10_000)}"d") VALUES\n('a');`;
    expect(preview(item({ rowCount: 2 }, [wide]))).toEndWith('…\n-- 2 more rows from customers.csv');
  });

  test('keeps the identity wrapping', () => {
    const entry = item({ rowCount: 1, payload: { kind: 'sql', statements: ["INSERT INTO t (id) VALUES\n(N'1');"], identityInsert: true } });
    expect(preview(entry, 'SQLServer')).toBe(
      "SET IDENTITY_INSERT [public].[t] ON;\nGO\nINSERT INTO t (id) VALUES\n(N'1');\nGO\nSET IDENTITY_INSERT [public].[t] OFF;",
    );
  });

  test('previews and counts read only the first statement', () => {
    const statements = new Proxy([`${INSERT}('1');`, 'x', 'x'], {
      get(target, key, receiver) {
        if (key === '1' || key === '2') throw new Error('read the payload');
        return Reflect.get(target, key, receiver);
      },
    });
    const entry = item({ rowCount: 3, payload: { kind: 'sql', statements, identityInsert: false } });
    const bundles = bundlesOf({ [t.id]: stageImport(emptyPending(), entry) });
    const expected = `${INSERT}('1');\n-- 2 more rows from customers.csv`;
    expect(previewForChange(bundles[0], { kind: 'import', tableId: t.id, importId: 'i1' }, 'PostgreSQL')).toBe(expected);
    expect(previewForAll(bundles, 'PostgreSQL')).toBe(expected);
    expect(rowStatementCount(bundles, 'PostgreSQL')).toBe(3);
  });
});

const result = (query: string, affectedRows = 0) => ({
  id: 'r', query, timestamp: '', executionTimeMs: 1, rows: [], affectedRows,
});

const UNCONFIRMED =
  'The server did not confirm the import, so its rows may already be saved. Check the table before approving again.';

describe('committedBeforeFailure', () => {
  const [u, w, x] = [table('u'), table('w'), table('x')];
  const bundles = bundlesOf(
    {
      [t.id]: stageImport(stageTableAction(emptyPending(), 'truncate'), item()),
      [u.id]: insertOf('Ada'),
      [w.id]: stageTableAction(emptyPending(), 'drop'),
      [x.id]: stageTableAction(emptyPending(), 'drop'),
    },
    [t, u, w, x],
  );
  const script = ['BEGIN', 'TRUNCATE TABLE t', 'BEGIN', 'INSERT 1', 'INSERT 2', 'INSERT u', 'DROP TABLE w', 'DROP TABLE x', 'COMMIT'];
  const failingAt = (index: number, category: 'constraint' | 'connection' = 'constraint') => [
    ...script.slice(0, index).map((query) => result(query)),
    { ...result(script[index]), error: 'boom', errorInfo: { category, message: 'boom' } },
  ];
  const nothing = { emptied: [], applied: [], dropped: [], maybeApplied: false };

  test('a failing import leaves only the empty behind', () => {
    for (const index of [2, 3, 4, 5]) {
      expect(committedBeforeFailure(bundles, failingAt(index), 'MySQL')).toEqual({ ...nothing, emptied: [t.id] });
    }
  });

  test('nothing is behind when the empty itself fails or the script never started', () => {
    expect(committedBeforeFailure(bundles, failingAt(0), 'MySQL')).toEqual(nothing);
    expect(committedBeforeFailure(bundles, failingAt(1), 'MySQL')).toEqual(nothing);
    expect(committedBeforeFailure(bundles, [{ ...result('BEGIN;\nTRUNCATE TABLE t;'), error: 'refused' }], 'MySQL')).toEqual(nothing);
    expect(committedBeforeFailure(bundles, [], 'MySQL')).toEqual(nothing);
  });

  test('a refused drop has already committed the import', () => {
    expect(committedBeforeFailure(bundles, failingAt(6), 'MySQL')).toEqual({
      emptied: [t.id],
      applied: [t.id, u.id],
      dropped: [],
      maybeApplied: false,
    });
    expect(committedBeforeFailure(bundles, failingAt(7), 'MySQL')).toEqual({
      emptied: [t.id],
      applied: [t.id, u.id, w.id],
      dropped: [w.id],
      maybeApplied: false,
    });
  });

  test('a connection lost at the first drop may not have committed', () => {
    const first = committedBeforeFailure(bundles, failingAt(6, 'connection'), 'MySQL');
    expect(first).toEqual({ ...nothing, emptied: [t.id], maybeApplied: true });
    expect(committedNote(first, bundles)).toBe(
      `The table public.t was already emptied. ${UNCONFIRMED}`,
    );
    expect(committedNote({ ...first, emptied: [] }, bundles)).toBe(UNCONFIRMED);
    const second = committedBeforeFailure(bundles, failingAt(7, 'connection'), 'MySQL');
    expect(second.applied).toHaveLength(3);
    expect(second.maybeApplied).toBe(false);
    expect(committedBeforeFailure(bundles, failingAt(4, 'connection'), 'MySQL').maybeApplied).toBe(false);
  });

  const failingCommit = (info: Partial<QueryErrorInfo> & Pick<QueryErrorInfo, 'category'>, commit = 'COMMIT') => [
    ...['BEGIN', 'INSERT 1', 'INSERT 2'].map((query) => result(query)),
    { ...result(commit), error: 'boom', errorInfo: { message: 'boom', ...info } },
  ];
  const importOnly = bundlesOf({ [t.id]: stageImport(emptyPending(), item()) });

  test('a COMMIT without an answer may have saved the import on every engine', () => {
    const maybe = { ...nothing, maybeApplied: true };
    for (const dialect of ['PostgreSQL', 'MySQL', 'Supabase'] as const) {
      expect(committedBeforeFailure(importOnly, failingCommit({ category: 'connection' }), dialect)).toEqual(maybe);
    }
    const tds = failingCommit({ category: 'other' }, 'COMMIT TRANSACTION');
    expect(committedBeforeFailure(importOnly, tds, 'SQL Server')).toEqual(maybe);
    const terminated = failingCommit({ category: 'connection', code: '57P01' });
    expect(committedBeforeFailure(importOnly, terminated, 'PostgreSQL')).toEqual(maybe);
    expect(unconfirmedImportNote(terminated)).toBe(UNCONFIRMED);
    expect(committedNote(maybe, importOnly)).toBe(UNCONFIRMED);
  });

  test('a COMMIT the server refused, or a connection lost before it, saved nothing', () => {
    const refused = failingCommit({ category: 'constraint', code: '23505' });
    const deadlock = failingCommit({ category: 'other', vendorCode: 1205 }, 'COMMIT TRANSACTION');
    const before = failingCommit({ category: 'connection' }, 'INSERT 3');
    for (const results of [refused, deadlock, before]) {
      expect(committedBeforeFailure(importOnly, results, 'PostgreSQL')).toEqual(nothing);
      expect(unconfirmedImportNote(results)).toBeUndefined();
    }
    expect(unconfirmedImportNote([result('COMMIT')])).toBeUndefined();
  });

  test('a COMMIT without an answer after a drop leaves nothing in doubt', () => {
    const committed = committedBeforeFailure(bundles, failingAt(8, 'connection'), 'MySQL');
    expect(committed.maybeApplied).toBe(false);
    expect(committed.applied).toHaveLength(4);
  });

  test('changes without an import get no note', () => {
    const edits = bundlesOf({ [u.id]: insertOf('Ada') }, [t, u]);
    expect(committedBeforeFailure(edits, failingCommit({ category: 'connection' }), 'PostgreSQL')).toEqual(nothing);
  });

  test('only for an import on an engine whose DDL commits', () => {
    expect(committedBeforeFailure(bundles, failingAt(4), 'PostgreSQL')).toEqual(nothing);
    const edits = bundlesOf({ [t.id]: stageTableAction(emptyPending(), 'truncate'), [u.id]: insertOf('Ada') }, [t, u]);
    expect(committedBeforeFailure(edits, failingAt(2), 'MySQL')).toEqual(nothing);
  });

  test('the note names what cannot be undone', () => {
    const note = (index: number) => committedNote(committedBeforeFailure(bundles, failingAt(index), 'MySQL'), bundles);
    expect(note(1)).toBeUndefined();
    expect(note(4)).toBe('The table public.t was already emptied.');
    expect(note(6)).toBe('The changes before this error were already applied.');
    expect(committedNote({ ...nothing, emptied: [t.id, u.id] }, bundles)).toBe(
      'These tables were already emptied: public.t, public.u.',
    );
  });
});

test('emptying discards a staged import, and a drop needs no such warning', () => {
  const staged = stageImport(emptyPending(), item());
  expect(emptyDiscardsImport(staged, 'truncate')).toBe(true);
  expect(stageTableAction(staged, 'truncate').imports).toBeUndefined();
  expect(emptyDiscardsImport(staged, 'drop')).toBe(false);
  expect(emptyDiscardsImport(emptyPending(), 'truncate')).toBe(false);
  expect(emptyDiscardsImport({ ...emptyPending(), imports: [] }, 'truncate')).toBe(false);
});

test('warns that emptying stays only beside an import on an engine whose DDL commits', () => {
  const emptied = stageTableAction(emptyPending(), 'truncate');
  const both = bundlesOf({ [t.id]: stageImport(emptied, item()) });
  expect(emptyOutlivesImport(both, 'MySQL')).toBe(true);
  expect(emptyOutlivesImport(both, 'PostgreSQL')).toBe(false);
  expect(emptyOutlivesImport(bundlesOf({ [t.id]: emptied }), 'MySQL')).toBe(false);
  expect(emptyOutlivesImport(bundlesOf({ [t.id]: stageImport(emptyPending(), item()) }), 'MySQL')).toBe(false);
});

describe('rowStatementCount', () => {
  test('rowStatementResults finds every import statement', () => {
    const emptied = bundlesOf({ [t.id]: stageImport(stageTableAction(emptyPending(), 'truncate'), item()) });
    const script = [
      result('BEGIN'),
      result('TRUNCATE TABLE `t`'),
      result('BEGIN'),
      result("INSERT INTO t VALUES ('1')", 500),
      result("INSERT INTO t VALUES ('2')", 3),
      result('DROP TABLE u'),
      result('COMMIT'),
    ];
    const found = rowStatementResults(script, rowStatementCount(emptied, 'MySQL'));
    expect(found).toEqual(script.slice(1, 5));
    expect(appliedSummary(found).message).toBe('503 rows inserted, 1 table truncated');
    expect(rowStatementCount(emptied, 'PostgreSQL')).toBe(3);
  });

  test('leaves out the identity switches', () => {
    const entry = item({ payload: { kind: 'sql', statements: ['INSERT 1;'], identityInsert: true } });
    expect(rowStatementCount(bundlesOf({ [t.id]: stageImport(emptyPending(), entry) }), 'SQLServer')).toBe(1);
  });

  test('a clipped INSERT still counts as rows inserted', () => {
    expect(appliedSummary([result("INSERT INTO t VALUES\n('it''s) ON CONFLI /* … */", 500)]).message).toBe(
      '500 rows inserted',
    );
  });
});

test('only an apply that holds an import asks for a short echo', () => {
  expect(echoLimitFor(bundlesOf({ [t.id]: stageImport(emptyPending(), item()) }))).toBe(2000);
  expect(echoLimitFor(bundlesOf({ [t.id]: stageCellUpdate(emptyPending(), 1, 'a', 1, 2) }))).toBeUndefined();
});

describe('on a document engine, which has no SQL module', () => {
  const staged = {
    nothing: [],
    'an import and a staged empty': bundlesOf({
      [t.id]: stageImport(stageTableAction(emptyPending(), 'truncate'), documents),
    }),
    'an import': bundlesOf({ [t.id]: stageImport(emptyPending(), documents) }),
    'a drop': bundlesOf({ [t.id]: stageTableAction(emptyPending(), 'drop') }),
  };

  test.each(Object.entries(staged))('the drawer can ask about %s', (_, bundles) => {
    expect(emptyOutlivesImport(bundles, 'MongoDB')).toBe(false);
    expect(echoLimitFor(bundles)).toBe(bundles.some((bundle) => bundle.imports.length > 0) ? 2000 : undefined);
    expect(() => rowStatementCount(bundles, 'MongoDB')).not.toThrow();
    expect(committedBeforeFailure(bundles, [], 'MongoDB').emptied).toEqual([]);
  });

  test('an import can be staged, counted, previewed and discarded', () => {
    const pending = stageImport(emptyPending(), documents);
    const ref = { kind: 'import', tableId: t.id, importId: 'd1' } as const;
    const [bundle] = flattenPending({ [t.id]: pending }, [], undefined);
    expect(countPendingChanges({ [t.id]: pending })).toBe(1);
    expect(previewForChange(bundle, ref, 'MongoDB')).toBe('');
    expect(previewForAll([bundle], 'MongoDB')).toBe('');
    expect(documentChangePreview(bundle, ref, { [t.id]: pending })).toContain('insertMany');
    expect(documentScriptPreview([bundle], { [t.id]: pending })).toContain('insertMany');
    expect(hasPending(removeChange(pending, ref))).toBe(false);
  });
});

describe('importStager', () => {
  const item = (): PendingImport => ({
    id: 'i',
    fileName: 'users.json',
    rowCount: 1,
    columns: ['a'],
    sample: [],
    payload: { kind: 'documents', documents: ['{}'] },
  });

  test('gives the same change however often React runs the update', () => {
    const update = importStager('shop.users', item());
    const first = update({});
    expect(first['shop.users'].imports?.[0].payload).toMatchObject({ idPrefix: expect.any(String) });
    expect(update({})).toEqual(first);
  });

  test('leaves other changes alone and refuses beside a staged drop', () => {
    const update = importStager('shop.users', item());
    const other = { 'shop.orders': emptyPending() };
    expect(update(other)['shop.orders']).toBe(other['shop.orders']);
    const dropped = { 'shop.users': { ...emptyPending(), tableAction: 'drop' as const } };
    expect(update(dropped)).toBe(dropped);
  });
});
