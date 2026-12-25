import { describe, expect, test } from 'bun:test';
import type { ImportCell, ImportRow } from '@db/shared';
import { tEn } from '../../i18n';
import type { ColumnDefinition, DatabaseDialect } from '../../types';
import { previewRows, sampleCell } from './previewRows';
import type { RowIssue, ScanTarget } from './scanImport';

const row = (line: number, cells: ImportCell[], extra: Partial<ImportRow> = {}): ImportRow => ({
  line,
  cells,
  extraCells: false,
  ...extra,
});
const sql = (columns: ColumnDefinition[], mapping: (string | null)[], dialect: DatabaseDialect = 'PostgreSQL'): ScanTarget => ({
  kind: 'sql',
  dialect,
  mapping,
  table: {
    id: 'public.t',
    schema: 'public',
    name: 't',
    rowCount: 0,
    sizeMb: 0,
    tags: [],
    columns,
    indexes: [],
    createdAt: '',
    updatedAt: '',
  },
});
const preview = (rows: ImportRow[], columns: string[], target: ScanTarget, issues: RowIssue[] = [], emptyAsNull = true) =>
  previewRows(rows, { columns, target, emptyAsNull, format: target.kind === 'jsonDocuments' ? 'json' : 'csv' }, issues, tEn);

describe('previewRows', () => {
  const columns: ColumnDefinition[] = [
    { name: 'id', type: 'integer', isNullable: false, defaultValue: '1' },
    { name: 'name', type: 'text' },
  ];

  test('shows the mapped columns as they will be inserted', () => {
    const result = preview([row(2, ['x', '', 'skipped'])], ['a', 'b', 'c'], sql(columns, ['name', 'id', null]));
    expect(result.columns).toEqual(['name', 'id']);
    expect(result.rows[0].cells).toEqual([
      { kind: 'value', text: 'x' },
      { kind: 'default', text: 'DEFAULT' },
    ]);
  });

  test('tells NULL, empty text and the word NULL apart', () => {
    const target = sql(columns, ['name']);
    expect(preview([row(2, [''])], ['a'], target).rows[0].cells).toEqual([{ kind: 'null', text: 'NULL' }]);
    expect(preview([row(2, [''])], ['a'], target, [], false).rows[0].cells).toEqual([{ kind: 'value', text: '' }]);
    expect(preview([row(2, ['NULL'])], ['a'], target).rows[0].cells).toEqual([{ kind: 'value', text: 'NULL' }]);
  });

  test('a cell with an error keeps the text of the file', () => {
    const [result] = preview([row(2, ['abc', 'Ada'], { extraCells: true })], ['a', 'b'], sql(columns, ['id', 'name'])).rows;
    expect(result.cells[0]).toEqual({ kind: 'value', text: 'abc', issue: 'wholeNumber' });
    expect(result.cells[1].issue).toBeUndefined();
    expect(result.issues).toEqual(['extraCells']);
    const both = row(2, ['1', 'Ada'], { strayQuote: true, extraCells: true });
    expect(preview([both], ['a', 'b'], sql(columns, ['id', 'name'])).rows[0].issues).toEqual(['strayQuote', 'extraCells']);
  });

  test('a blank identity column is an error where the engine refuses it', () => {
    const identity: ColumnDefinition[] = [{ name: 'id', type: 'int', isNullable: false, identity: { seed: 1, increment: 1 } }];
    expect(preview([row(2, [''])], ['id'], sql(identity, ['id'], 'SQLServer')).rows[0].cells[0].issue).toBe('required');
  });

  test('long values are cut', () => {
    const [{ cells }] = preview([row(2, ['x'.repeat(100_000)])], ['a'], sql(columns, ['name'])).rows;
    expect(cells[0].text.length).toBeLessThan(300);
  });

  test('a document row leaves out the fields it does not have', () => {
    const target: ScanTarget = {
      kind: 'csvDocuments',
      fields: [
        { source: 0, path: 'a.b', type: 'auto' },
        { source: 1, path: 'n', type: 'int32' },
      ],
    };
    const result = preview([row(2, ['', 'x'])], ['c', 'd'], target);
    expect(result.columns).toEqual(['a.b', 'n']);
    expect(result.rows[0].cells[0]).toEqual({ kind: 'missing', text: '' });
    expect(result.rows[0].cells[1]).toMatchObject({ text: 'x', issue: { message: expect.any(String) } });
  });

  test('fields that cannot share a document show nothing', () => {
    const target: ScanTarget = { kind: 'csvDocuments', fields: [{ source: 0, path: '', type: 'auto' }] };
    expect(preview([row(2, ['1'])], ['a'], target)).toEqual({ columns: [], rows: [] });
  });

  test('JSON documents tell null from a field that is not there, and show what the server refused', () => {
    const rows = [
      row(1, [null, { missing: true }], { raw: '{\n"a": null\n}' }),
      row(4, [{ number: '1' }, { json: '{}' }], { raw: '{"a":1,"b":{}}' }),
    ];
    const issues: RowIssue[] = [{ row: 0, line: 2, issue: { message: 'refused' } }];
    const result = preview(rows, ['a', 'b'], { kind: 'jsonDocuments' }, issues);
    expect(result.rows[0].cells.map(({ kind }) => kind)).toEqual(['null', 'missing']);
    expect(result.rows[0].issues).toEqual([{ message: 'refused' }]);
    expect(result.rows[1].cells.map(({ text }) => text)).toEqual(['1', '{}']);
    expect(result.rows[1].issues).toEqual([]);
  });

  test('a refused document built from CSV marks the cell the server named', () => {
    const target: ScanTarget = { kind: 'csvDocuments', fields: [{ source: 0, path: 'a', type: 'ejson' }] };
    const issues: RowIssue[] = [{ row: 0, line: 2, column: 'x', value: '{"$oid":1}', issue: { message: 'refused' } }];
    const [result] = preview([row(2, ['{"$oid":1}'])], ['x'], target, issues).rows;
    expect(result.cells[0].issue).toEqual({ message: 'refused' });
  });

  test('records on one line keep their own problems', () => {
    const documents = [1, 2, 3].map((n) => row(1, [{ number: String(n) }], { raw: `{"a":${n}}` }));
    const refused: RowIssue[] = [{ row: 1, line: 1, issue: { message: 'refused' } }];
    const collection = preview(documents, ['a'], { kind: 'jsonDocuments' }, refused);
    expect(collection.rows.map(({ issues }) => issues.length)).toEqual([0, 1, 0]);

    const cells = ['1', 'x', '3'].map((text) => row(1, [text]));
    const found: RowIssue[] = [{ row: 1, line: 1, column: 'id', value: 'x', issue: 'wholeNumber' }];
    const table = preview(cells, ['id'], sql(columns, ['id']), found);
    expect(table.rows.map(({ cells: [cell] }) => cell.issue)).toEqual([undefined, 'wholeNumber', undefined]);
  });
});

test('a staged sample tells keywords from the same text', () => {
  const sample = { a: null, b: '', c: 'DEFAULT', d: { default: true as const } };
  const kinds = ['a', 'b', 'c', 'd', 'constructor'].map((column) => sampleCell(sample, column));
  expect(kinds).toEqual([
    { kind: 'null', text: 'NULL' },
    { kind: 'value', text: '' },
    { kind: 'value', text: 'DEFAULT' },
    { kind: 'default', text: 'DEFAULT' },
    { kind: 'missing', text: '' },
  ]);
});
