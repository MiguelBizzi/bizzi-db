import { describe, expect, test } from 'bun:test';
import {
  buildExportFile,
  copyCsvShortcut,
  documentExportFileName,
  documentExportRequest,
  documentExportTargetFor,
  exportRefusal,
  exportFileName,
  formatExport,
  inferQualifiedTable,
} from './dataExport';
import { sqlLiteral } from './dialectQuote';
import { findRequestFor } from './document/collectionView';
import type { FilterClause } from '@db/shared';

const sample = {
  columns: ['id', 'name', 'active', 'note'],
  rows: [
    { id: 1, name: 'Ada', active: true, note: null },
    { id: 2, name: 'O\'Brien, Jr', active: false, note: 'line\nbreak' },
  ],
  schema: 'public',
  tableName: 'users',
};

describe('formatExport', () => {
  test('csv quotes commas, quotes, and newlines; leaves null empty', () => {
    const csv = formatExport(sample, 'csv');
    expect(csv).toBe(
      [
        'id,name,active,note',
        '1,Ada,true,',
        '2,"O\'Brien, Jr",false,"line\nbreak"',
      ].join('\n')
    );
  });

  test('json preserves types and null', () => {
    const parsed = JSON.parse(formatExport(sample, 'json'));
    expect(parsed).toEqual([
      { id: 1, name: 'Ada', active: true, note: null },
      { id: 2, name: "O'Brien, Jr", active: false, note: 'line\nbreak' },
    ]);
  });

  test('markdown builds a table and escapes pipes', () => {
    const md = formatExport(
      {
        columns: ['a', 'b'],
        rows: [{ a: 'x|y', b: null }],
      },
      'markdown'
    );
    expect(md).toBe(['| a | b |', '| --- | --- |', '| x\\|y |  |'].join('\n'));
  });

  test('sql emits a multi-row INSERT with typed literals', () => {
    const sql = formatExport(sample, 'sql', 'PostgreSQL');
    expect(sql).toBe(
      [
        'INSERT INTO "public"."users" ("id", "name", "active", "note") VALUES',
        "  (1, 'Ada', TRUE, NULL),",
        "  (2, 'O''Brien, Jr', FALSE, 'line\nbreak');",
      ].join('\n')
    );
  });

  test('sql server chunks inserts at 1000 rows and can set identity insert', () => {
    const rows = Array.from({ length: 1001 }, (_, index) => ({ id: index }));
    const sql = formatExport(
      { columns: ['id'], rows, tableName: 'orders', schema: 'dbo', identityInsert: true },
      'sql',
      'SQLServer',
    );
    const inserts = sql.split('INSERT INTO').length - 1;
    expect(inserts).toBe(2);
    expect(sql.startsWith('SET IDENTITY_INSERT [dbo].[orders] ON;')).toBe(true);
    expect(sql.endsWith('SET IDENTITY_INSERT [dbo].[orders] OFF;')).toBe(true);
    expect(sql).toContain('(0)');
    expect(sql).toContain('(1000)');
  });

  test('empty rows still emit headers for csv and an empty json array', () => {
    const empty = { columns: ['id'], rows: [] as Record<string, unknown>[] };
    expect(formatExport(empty, 'csv')).toBe('id');
    expect(formatExport(empty, 'json')).toBe('[]');
  });
});

describe('exports of repeated and unnamed columns', () => {
  const joined = {
    columns: ['id', 'id (2)', '#3', '#4'],
    columnNames: new Map([['id', 'id'], ['id (2)', 'id'], ['#3', ''], ['#4', '']]),
    rows: [{ id: 1, 'id (2)': 2, '#3': 'x', '#4': null }],
    tableName: 'a',
  };

  test('csv and markdown head each value with the name the query gave it', () => {
    expect(formatExport(joined, 'csv', 'PostgreSQL')).toBe('id,id,,\n1,2,x,');
    expect(formatExport(joined, 'markdown', 'PostgreSQL').split('\n')[0]).toBe('| id | id |  |  |');
  });

  test('json keeps every value under its own key', () => {
    expect(JSON.parse(formatExport(joined, 'json', 'PostgreSQL'))).toEqual(joined.rows);
  });

  test('sql is refused, since an INSERT cannot name the columns', () => {
    expect(() => formatExport(joined, 'sql', 'PostgreSQL')).toThrow(
      'The column "id" appears more than once. Give each column its own name with AS to use SQL.'
    );
    const unnamed = { columns: ['a', ''], rows: [{ a: 1, '': 2 }] };
    expect(() => formatExport(unnamed, 'sql', 'SQL Server')).toThrow(
      'Column 2 has no name. Name it with AS to use SQL.'
    );
  });

  test('only sql is refused, and only for such columns', () => {
    expect(exportRefusal(joined, 'csv')).toBeNull();
    expect(exportRefusal(joined, 'sql')).not.toBeNull();
    expect(exportRefusal(sample, 'sql')).toBeNull();
  });
});

describe('sqlLiteral', () => {
  test('quotes strings and json, leaves numbers and null', () => {
    expect(sqlLiteral(null, 'PostgreSQL')).toBe('NULL');
    expect(sqlLiteral(42, 'PostgreSQL')).toBe('42');
    expect(sqlLiteral(true, 'PostgreSQL')).toBe('TRUE');
    expect(sqlLiteral("it's", 'PostgreSQL')).toBe("'it''s'");
    expect(sqlLiteral({ a: 1 }, 'PostgreSQL')).toBe(`'{"a":1}'`);
  });
});

describe('exportFileName', () => {
  test('uses short extensions including .md', () => {
    expect(exportFileName(sample, 'csv')).toBe('users_export.csv');
    expect(exportFileName(sample, 'markdown')).toBe('users_export.md');
    expect(exportFileName(sample, 'sql')).toBe('users_export.sql');
  });
});

describe('inferQualifiedTable', () => {
  test('reads schema-qualified FROM tables', () => {
    expect(inferQualifiedTable('SELECT * FROM "public"."orders" LIMIT 10')).toEqual({
      schema: 'public',
      table: 'orders',
    });
    expect(inferQualifiedTable('select id from users')).toEqual({
      schema: '',
      table: 'users',
    });
  });

  test('falls back when there is no FROM table', () => {
    expect(inferQualifiedTable('SELECT 1')).toEqual({
      schema: '',
      table: 'query_result',
    });
  });

  test.each([
    ["SELECT 'mail from bob' AS x FROM orders", '', 'orders'],
    ['SELECT (SELECT max(id) FROM logs) AS m, id FROM orders', '', 'orders'],
    ['SELECT extract(year FROM d) FROM orders', '', 'orders'],
    ['SELECT * FROM [dbo].[order items]', 'dbo', 'order items'],
    ['SELECT * FROM (SELECT * FROM a) t', '', 'query_result'],
    ['WITH recent AS (SELECT * FROM logs) SELECT * FROM orders', '', 'orders'],
    ['SELECT "from x" FROM orders', '', 'orders'],
    ['SELECT `from x` FROM orders', '', 'orders'],
    ['SELECT [from x] FROM orders', '', 'orders'],
    ['SELECT "a)", `b(`, [it\'s] FROM orders', '', 'orders'],
    ["SELECT 'it''s from bob', '--', '/*' FROM orders", '', 'orders'],
    ['SELECT $$from a$$, $t$ ( $t$ FROM orders', '', 'orders'],
    ["SELECT 1 -- it's from a\n/* from b */ FROM /* c */ orders", '', 'orders'],
    ['SELECT a IS DISTINCT FROM b FROM orders', '', 'orders'],
    ['SELECT * FROM pedidos_ação', '', 'pedidos_ação'],
    ['SELECT * FROM shop.dbo.orders', '', 'query_result'],
    ['SELECT * FROM shop..orders', '', 'query_result'],
    ['SELECT * FROM [a]]b]', '', 'query_result'],
    ["SELECT 'it\\'s from bob' AS x FROM orders", '', 'query_result'],
    ['SELECT * FROM "a""b"', '', 'query_result'],
    ['SELECT $x$ from a FROM orders', '', 'query_result'],
  ])('names the outer table of %s', (sql, schema, table) => {
    expect(inferQualifiedTable(sql)).toEqual({ schema, table });
  });

  test.each([
    ['a 200,000 character literal', `'${'a'.repeat(200_000)}'`, 'orders'],
    ['200,000 unmatched brackets', '['.repeat(200_000), 'query_result'],
    ['200,000 unmatched double quotes', '"'.repeat(200_001), 'query_result'],
    ['200,000 unclosed dollar quotes', Array.from({ length: 200_000 }, (_, i) => `$t${i}$`).join(' '), 'query_result'],
  ])('reads past %s', (_, column, table) => {
    expect(inferQualifiedTable(`SELECT ${column} FROM orders`)).toEqual({ schema: '', table });
  });
});

describe('copyCsvShortcut', () => {
  test('follows the platform modifier', () => {
    expect(copyCsvShortcut('windows')).toBe('Ctrl+C');
    expect(copyCsvShortcut('macos')).toBe('⌘C');
  });
});

describe('buildExportFile', () => {
  test('csv gets a BOM so spreadsheets read UTF-8', () => {
    const file = buildExportFile(sample, 'csv');
    expect(file.content.startsWith('\uFEFFid,name')).toBe(true);
    expect(file).toMatchObject({
      fileName: 'users_export.csv',
      extension: 'csv',
      filterLabel: 'CSV',
    });
  });

  test('other formats are written as formatted', () => {
    const file = buildExportFile(sample, 'json');
    expect(file.content).toBe(formatExport(sample, 'json'));
    expect(file.extension).toBe('json');
  });
});

describe('document export', () => {
  const coll = (name: string) => ({
    id: `shop.${name}`,
    database: 'shop',
    name,
    kind: 'collection' as const,
    capped: false,
    indexes: [],
  });

  test('names the file after the sanitized collection', () => {
    expect(documentExportFileName(coll('order items'), 'ndjson')).toBe('order_items_export.ndjson');
    expect(documentExportFileName(coll('users'), 'jsonArray')).toBe('users_export.json');
    expect(documentExportFileName(coll('///'), 'csv')).toBe('export_export.csv');
  });

  test('builds the request from the applied query', () => {
    const target = {
      connectionId: 'c1',
      collection: coll('users'),
      inputs: { filter: '{ a: 1 }', projection: '{ a: 1 }', sort: '{ a: -1 }' },
    };
    expect(documentExportRequest(target, 'csv', 'canonical')).toEqual({
      connectionId: 'c1',
      ns: { database: 'shop', collection: 'users' },
      filter: '{ a: 1 }',
      projection: '{ a: 1 }',
      sort: '{ a: -1 }',
      format: 'csv',
      mode: 'canonical',
      fileName: 'users_export.csv',
      filters: [],
      filterTypes: {},
    });
  });

  describe('export target of the grid', () => {
    const filters: FilterClause[] = [{ id: 'f1', column: 'age', operator: '>', value: '30', enabled: true }];
    const query = { connectionId: 'c1', limit: 50, skip: 100, filters, filterTypes: { age: ['int'] } };

    test('carries the filter-bar filters and their types when Advanced is off', () => {
      const find = findRequestFor(coll('users'), query, { enabled: false, text: '{ name: 1 }' });
      const target = documentExportTargetFor('c1', coll('users'), find);
      expect(target.inputs).toEqual({ filter: '', projection: '', sort: '' });
      expect(target.filters).toEqual(filters);
      expect(target.filterTypes).toEqual({ age: ['int'] });
      const request = documentExportRequest(target, 'ndjson', 'relaxed');
      expect(request.filters).toEqual(filters);
      expect(request.filterTypes).toEqual({ age: ['int'] });
    });

    test('carries only the raw filter when Advanced is on', () => {
      const find = findRequestFor(coll('users'), query, { enabled: true, text: '{ age: { $gt: 30 } }' });
      const request = documentExportRequest(documentExportTargetFor('c1', coll('users'), find), 'csv', 'relaxed');
      expect(request.filter).toBe('{ age: { $gt: 30 } }');
      expect(request.filters).toEqual([]);
      expect(request.filterTypes).toEqual({});
    });
  });
});

describe('exports never take the UI locale', () => {
  const data = {
    columns: ['amount', 'created_at'],
    rows: [{ amount: 1234.5, created_at: '2026-11-14 10:00:00' }],
    schema: 'public',
    tableName: 'orders',
  };

  test('formatExport has no locale input and writes numbers and timestamps as stored', () => {
    expect(formatExport.length).toBeLessThanOrEqual(3);
    expect(formatExport(data, 'csv')).toBe('amount,created_at\n1234.5,2026-11-14 10:00:00');
    expect(JSON.parse(formatExport(data, 'json'))).toEqual([
      { amount: 1234.5, created_at: '2026-11-14 10:00:00' },
    ]);
    expect(formatExport(data, 'markdown')).toBe(
      ['| amount | created_at |', '| --- | --- |', '| 1234.5 | 2026-11-14 10:00:00 |'].join('\n')
    );
  });
});

describe('SQL export of hex', () => {
  const input = {
    columns: ['data', 'note'],
    rows: [{ data: '\\xDEAD', note: '\\xDEAD' }],
    tableName: 't',
  };

  test('is binary only in a binary column', () => {
    const sql = formatExport({ ...input, binaryColumns: new Set(['data']) }, 'sql', 'MySQL');
    expect(sql).toContain("(X'DEAD', '\\\\xDEAD')");
  });

  test('is text when no column is known to be binary', () => {
    expect(formatExport(input, 'sql', 'SQLServer')).toContain("(N'\\xDEAD', N'\\xDEAD')");
  });
});
