import { describe, expect, test } from 'bun:test';
import type { DatabaseDialect, PendingImport, PendingModifications, TableSchema } from '../types';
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
  sqlForAll,
  sqlForBundle,
  sqlForChange,
  stageCellUpdate,
  stageTableAction,
  withoutApplied,
  type TablePendingBundle,
} from './pendingChanges';
import { echoLimitFor, importPreviewSql, rowStatementCount, sqlForImport, stageImport } from './pendingImport';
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

const bundlesOf = (pending: Record<string, PendingModifications>, tables = [t]) => flattenPending(pending, tables);
const bundleOf = (pending: PendingModifications): TablePendingBundle => bundlesOf({ [t.id]: pending })[0];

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
    expect(sqlForBundle(bundleOf(emptied), 'PostgreSQL')).toBe(
      `TRUNCATE TABLE "public"."t";\n${INSERT}('1');\n${INSERT}('2');`,
    );
  });

  test('an engine whose TRUNCATE commits opens a new transaction after it', () => {
    expect(sqlForAll(bundlesOf({ [t.id]: emptied }), 'MySQL')).toBe(
      `BEGIN;\nTRUNCATE TABLE \`public\`.\`t\`;\nBEGIN;\n${INSERT}('1');\n${INSERT}('2');\nCOMMIT;`,
    );
    expect(sqlForAll(bundlesOf({ [t.id]: emptied }), 'PostgreSQL').match(/BEGIN;/g)).toHaveLength(1);
    expect(sqlForBundle(bundleOf(stageTableAction(emptyPending(), 'truncate')), 'MySQL')).not.toContain('BEGIN');
  });

  test('emptying one table does not commit part of an import into another', () => {
    const other = table('u');
    const bundles = bundlesOf(
      { [t.id]: stageImport(emptyPending(), item()), [other.id]: stageTableAction(emptyPending(), 'truncate') },
      [t, other],
    );
    expect(sqlForAll(bundles, 'MySQL')).toBe(
      `BEGIN;\nTRUNCATE TABLE \`public\`.\`u\`;\nBEGIN;\n${INSERT}('1');\n${INSERT}('2');\nCOMMIT;`,
    );
    expect(rowStatementsForAll(bundles, 'PostgreSQL')).toEndWith('TRUNCATE TABLE "public"."u";');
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
    expect(sqlForAll(bundlesOf({ [t.id]: pending }), 'PostgreSQL')).toBe('');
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

describe('rowStatementCount', () => {
  const result = (query: string, affectedRows = 0) => ({
    id: 'r', query, timestamp: '', executionTimeMs: 1, rows: [], affectedRows,
  });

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
