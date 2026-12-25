import { describe, expect, test } from 'bun:test';
import type { ImportCell, ImportRow } from '@db/shared';
import type { ColumnDefinition, DatabaseDialect, TableSchema } from '../../types';
import { MessageError } from '../messageError';
import type { FieldType } from './documentRows';
import { MAX_LISTED_ISSUES, SCAN_PAGE, scanImport, type ScanInput, type ScanIo, type ScanTarget } from './scanImport';

const COLUMNS: ColumnDefinition[] = [
  { name: 'id', type: 'integer', isNullable: false },
  { name: 'name', type: 'text' },
];

function table(columns: ColumnDefinition[]): TableSchema {
  return {
    id: 'public.t',
    name: 't',
    schema: 'public',
    rowCount: 0,
    sizeMb: 0,
    tags: [],
    columns,
    indexes: [],
    createdAt: '',
    updatedAt: '',
  };
}

function sql(columns = COLUMNS, dialect: DatabaseDialect = 'PostgreSQL'): ScanTarget {
  return { kind: 'sql', table: table(columns), dialect, mapping: columns.map((column) => column.name) };
}

const row = (cells: ImportCell[], line: number, extra: Partial<ImportRow> = {}): ImportRow => ({
  line,
  cells,
  extraCells: false,
  ...extra,
});
const rowsOf = (count: number, cells: (i: number) => ImportCell[]) =>
  Array.from({ length: count }, (_, i) => row(cells(i), i + 2));
const csvFields = (type: FieldType): ScanTarget => ({ kind: 'csvDocuments', fields: [{ source: 0, path: 'a', type }] });
const documentRows = (...documents: string[]) =>
  documents.map((raw, i) => row([{ missing: true }], i + 1, { raw }));

interface Setup extends Partial<Omit<ScanInput, 'target'>>, Partial<Omit<ScanIo, 'signal'>> {
  controller?: AbortController;
}

function setup(rows: ImportRow[], target: ScanTarget, overrides: Setup = {}) {
  const { controller = new AbortController(), rowCount, columns, emptyAsNull, format, ...io } = overrides;
  const progress: number[] = [];
  const pages: [number, number][] = [];
  const checked: string[][] = [];
  const names = target.kind === 'sql' ? target.table.columns.map((column) => column.name) : ['a'];
  const result = scanImport(
    {
      rowCount: rowCount ?? rows.length,
      columns: columns ?? names,
      target,
      emptyAsNull: emptyAsNull ?? true,
      format: format ?? (target.kind === 'jsonDocuments' ? 'json' : 'csv'),
    },
    {
      rows: async (offset, limit) => {
        pages.push([offset, limit]);
        return rows.slice(offset, offset + limit);
      },
      check: async (documents) => {
        checked.push(documents);
        return documents.map(() => null);
      },
      onProgress: (done) => progress.push(done),
      signal: controller.signal,
      now: () => 0,
      ...io,
    }
  );
  return { result, progress, pages, checked };
}

async function scan(rows: ImportRow[], target: ScanTarget, overrides: Setup = {}) {
  const result = await setup(rows, target, overrides).result;
  if (!result) throw new Error('the scan was aborted');
  return result;
}

const documentsOf = (result: { payload: { kind: string } }) => (result.payload as unknown as { documents: string[] }).documents;
const statementsOf = (result: { payload: { kind: string } }) =>
  (result.payload as unknown as { statements: string[] }).statements;

describe('paging', () => {
  test('pages through 2,500 rows and reports progress', async () => {
    const run = setup(rowsOf(2500, (i) => [String(i), 'x']), sql());
    const result = await run.result;
    expect(run.pages).toEqual([[0, SCAN_PAGE], [1000, SCAN_PAGE], [2000, 500]]);
    expect(run.progress).toEqual([1000, 2000, 2500]);
    expect(result).toMatchObject({ rowCount: 2500, errorRows: 0, issueCount: 0, issues: [] });
    expect(statementsOf(result!).join('').match(/, 'x'\)/g)).toHaveLength(2500);
  });

  test('a rejected page rejects the scan', async () => {
    const rows = () => Promise.reject(new Error('gone'));
    await expect(setup(rowsOf(1, () => ['1', 'x']), sql(), { rows }).result).rejects.toThrow('gone');
  });

  test('a page with too few or too many rows rejects the scan', async () => {
    const all = rowsOf(1500, (i) => [String(i), 'x']);
    await expect(setup(all, sql(), { rowCount: 1501 }).result).rejects.toBeInstanceOf(MessageError);
    await expect(setup(all, sql(), { rowCount: 900, rows: async () => all }).result).rejects.toBeInstanceOf(MessageError);
  });

  test('a row with fewer cells than the file has columns rejects the scan', async () => {
    await expect(setup([row(['1'], 2)], sql()).result).rejects.toBeInstanceOf(MessageError);
  });

  test('returns null when aborted between pages', async () => {
    const controller = new AbortController();
    const run = setup(rowsOf(2500, (i) => [String(i), 'x']), sql(), { controller, onProgress: () => controller.abort() });
    expect(await run.result).toBeNull();
    expect(run.pages).toHaveLength(1);
  });

  test('returns null when the file is released because of the abort', async () => {
    const controller = new AbortController();
    const rows = () => {
      controller.abort();
      return Promise.reject(new Error('gone'));
    };
    expect(await setup(rowsOf(1, () => ['1', 'x']), sql(), { controller, rows }).result).toBeNull();
  });
});

describe('yielding', () => {
  test('pauses each time the work passes 16 ms', async () => {
    let clock = 0;
    let pauses = 0;
    await scan(rowsOf(100, (i) => [String(i), 'x']), sql(), {
      now: () => clock++,
      pause: async () => {
        pauses += 1;
      },
    });
    expect(pauses).toBe(5);
  });

  test('stops inside a page when aborted during a pause', async () => {
    const controller = new AbortController();
    let clock = 0;
    const run = setup(rowsOf(100, (i) => [String(i), 'x']), sql(), {
      controller,
      now: () => (clock += 10),
      pause: async () => controller.abort(),
    });
    expect(await run.result).toBeNull();
    expect(run.progress).toEqual([]);
  });

  test('the default pause lets other tasks run', async () => {
    let clock = 0;
    let ran = false;
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      ran = true;
      port1.close();
    };
    port2.postMessage(null);
    const seen: boolean[] = [];
    await scan(rowsOf(10, (i) => [String(i), 'x']), sql(), {
      now: () => (clock += 10),
      onProgress: () => seen.push(ran),
    });
    expect(seen.at(-1)).toBe(true);
  });
});

describe('issues', () => {
  test('rows with errors are counted once and left out of the payload', async () => {
    const both = [...COLUMNS, { name: 'n', type: 'integer' }];
    const result = await scan([row(['x', 'bad', 'y'], 2), row(['1', 'good', '2'], 3)], sql(both));
    expect(result.errorRows).toBe(1);
    expect(result.issueCount).toBe(2);
    expect(result.issues).toHaveLength(2);
    expect(statementsOf(result)).toEqual([`INSERT INTO "public"."t" ("id", "name", "n") VALUES\n('1', 'good', '2');`]);
  });

  test('lists 200 issues and counts the rest', async () => {
    const result = await scan(rowsOf(1300, () => ['x', 'y']), sql());
    expect(result.issues).toHaveLength(MAX_LISTED_ISSUES);
    expect(result.errorRows).toBe(1300);
    expect(result.issueCount).toBe(1300);
    expect(result.payload).toEqual({ kind: 'sql', statements: [], identityInsert: false });
  });

  test('extra cells are an issue', async () => {
    const result = await scan([row(['1', 'x'], 7, { extraCells: true })], sql());
    expect(result.issues).toEqual([{ row: 0, line: 7, issue: 'extraCells' }]);
    const stray = await scan([row(['1', 'x'], 7, { strayQuote: true }), row(['2', 'y'], 8)], sql());
    expect(stray.issues).toEqual([{ row: 0, line: 7, issue: 'strayQuote' }]);
    expect(stray.errorRows).toBe(1);
    expect(result.errorRows).toBe(1);
  });

  test('issues count rows from the start of the file, across pages', async () => {
    const rows = rowsOf(1002, (i) => [i === 1001 ? 'x' : '1', 'a']).map((each) => ({ ...each, line: 1 }));
    expect((await scan(rows, sql(), { format: 'json' })).issues).toMatchObject([{ row: 1001, line: 1 }]);
    const documents = Array.from({ length: 1002 }, (_, i) => row([{ missing: true }], 1, { raw: `{"a":${i}}` }));
    const run = setup(documents, { kind: 'jsonDocuments' }, {
      check: async (texts) => texts.map((text) => (text === '{"a":1001}' ? { message: 'bad', line: 1 } : null)),
    });
    expect((await run.result)!.issues).toMatchObject([{ row: 1001, line: 1 }]);
  });

  test('every issue names its line and the column of the file', async () => {
    const target: ScanTarget = { kind: 'sql', table: table(COLUMNS), dialect: 'PostgreSQL', mapping: [null, 'id'] };
    const result = await scan([row(['skipped', '1.5'], 9)], target, { columns: ['Note', 'Code'] });
    expect(result.issues).toEqual([{ row: 0, line: 9, column: 'Code', value: '1.5', issue: 'wholeNumber' }]);
  });

  test('a value is cut to 80 characters without splitting one', async () => {
    const values = ['x'.repeat(5000), `${'x'.repeat(79)}😀😀`];
    const result = await scan(values.map((value, i) => row([value, ''], i + 2)), sql());
    expect(result.issues.map((issue) => issue.value)).toEqual(['x'.repeat(80), 'x'.repeat(79)]);
  });

  test('a cell with no value has none in its issue', async () => {
    const result = await scan([row([{ missing: true }, 'x'], 2), row([null, 'x'], 3)], sql(), { format: 'json' });
    expect(result.issues).toEqual([
      { row: 0, line: 2, column: 'id', issue: 'required' },
      { row: 1, line: 3, column: 'id', issue: 'required' },
    ]);
  });
});

describe('SQL', () => {
  const identity = { seed: 1, increment: 1 };

  test('keeps a sample of the first 20 valid rows', async () => {
    const result = await scan(rowsOf(50, (i) => [i === 0 ? 'x' : String(i), `n${i}`]), sql());
    expect(result.sample).toHaveLength(20);
    expect(result.sample[0]).toEqual({ id: '1', name: 'n1' });
    expect(result.sample[19]).toEqual({ id: '20', name: 'n20' });
  });

  test('the sample tells a column default from NULL', async () => {
    const columns: ColumnDefinition[] = [
      { name: 'at', type: 'timestamp', defaultValue: 'now()' },
      { name: 'note', type: 'text' },
      { name: 'flag', type: 'boolean' },
      { name: 'data', type: 'bytea' },
    ];
    const result = await scan([row([{ missing: true }, '', 'yes', '\\x41'], 2)], sql(columns));
    expect(result.sample).toEqual([{ at: { default: true }, note: null, flag: 'true', data: '\\x41' }]);
  });

  test('a blank identity cell is refused only where the engine takes no DEFAULT there', async () => {
    const columns: ColumnDefinition[] = [{ name: 'id', type: 'int', isNullable: false, identity }];
    const rows = [row([''], 2), row([{ missing: true }], 3), row(['5'], 4)];
    const refused = await scan(rows, sql(columns, 'SQLServer'));
    expect(refused.issues.map(({ line, issue }) => [line, issue])).toEqual([[2, 'required'], [3, 'required']]);
    expect(refused.payload).toMatchObject({ kind: 'sql', identityInsert: true });
    expect((await scan(rows, sql(columns, 'PostgreSQL'))).errorRows).toBe(0);
  });

  test('a mapping that cannot be inserted rejects the scan', async () => {
    for (const mapping of [[null, null], ['id', 'id'], ['id', 'gone']]) {
      const target: ScanTarget = { kind: 'sql', table: table(COLUMNS), dialect: 'PostgreSQL', mapping };
      await expect(setup([row(['1', 'x'], 2)], target).result).rejects.toThrow();
    }
  });
});

describe('documents', () => {
  test('JSON documents pass through unchanged and check failures become issues', async () => {
    const documents = ['{"a" : 1.10}', '{"a": {"$oid": "x"}}', '{ "a":\n 9007199254740993 }'];
    const run = setup(documentRows(...documents), { kind: 'jsonDocuments' }, {
      check: async (texts) => texts.map((text) => (text.includes('$oid') ? { message: 'bad id', line: 1 } : null)),
    });
    const result = (await run.result)!;
    expect(result.payload).toEqual({ kind: 'documents', documents: [documents[0], documents[2]] });
    expect(result.issues).toEqual([{ row: 1, line: 2, value: documents[1], issue: { message: 'bad id' } }]);
    expect(result.sample).toHaveLength(2);
  });

  test('checks the documents of each page', async () => {
    const documents = Array.from({ length: 1001 }, (_, i) => `{"a": ${i}}`);
    const json = setup(documentRows(...documents), { kind: 'jsonDocuments' });
    await json.result;
    expect(json.checked.map((page) => page.length)).toEqual([1000, 1]);
    const csv = setup(rowsOf(1001, (i) => [String(i)]), csvFields('int32'));
    const result = (await csv.result)!;
    expect(csv.checked.map((page) => page.length)).toEqual([1000, 1]);
    expect(csv.checked.flat()).toEqual(documentsOf(result));
  });

  test('SQL rows are not checked as documents', async () => {
    const run = setup(rowsOf(1, () => ['1', 'x']), sql());
    await run.result;
    expect(run.checked).toEqual([]);
  });

  test('a CSV row whose document is refused is an issue with its line', async () => {
    const rows = [row(['x'], 2), row(['{"$oid": "zz"}'], 3), row(['{"b": 1}'], 4), row(['y'], 5)];
    const run = setup(rows, csvFields('ejson'), {
      check: async (texts) => {
        expect(texts).toHaveLength(2);
        return texts.map((text) => (text.includes('$oid') ? { message: 'bad id', line: 2 } : null));
      },
    });
    const result = (await run.result)!;
    expect(result.issues.map(({ line }) => line)).toEqual([2, 3, 5]);
    expect(result.issues[1]).toEqual({ row: 1, line: 3, column: 'a', value: '{"$oid": "zz"}', issue: { message: 'bad id' } });
    expect(result).toMatchObject({ errorRows: 3, issueCount: 3, sample: [{ a: '{"b": 1}' }] });
    expect(documentsOf(result)).toEqual(['{\n  "a": {"b": 1}\n}']);
  });

  test('a JSON document names the line of the file', async () => {
    const rows = [
      row([{ missing: true }], 500, { raw: '{"a": 1e999}' }),
      row([{ missing: true }], 501, { raw: '{\n  "a": 1,\n  "b": {"$oid": "zz"}\n}' }),
      row([{ missing: true }], 505, { raw: '[1]' }),
    ];
    const answers = [
      { message: '1e999 is out of range for a double; use {"$numberDouble": "Infinity"}', line: 1 },
      { message: '$oid: invalid ObjectId', line: 3 },
      { message: 'expected a document such as { "field": value }' },
    ];
    const result = await scan(rows, { kind: 'jsonDocuments' }, { check: async () => answers });
    expect(result.issues).toEqual(
      [500, 503, 505].map((line, i) => ({ row: i, line, value: rows[i].raw, issue: { message: answers[i].message } }))
    );
  });

  test('a refused CSV document names the column that wrote the refused line', async () => {
    const fields = [
      { source: 2, path: 'x.id', type: 'ejson' as const },
      { source: 0, path: 'x.gone.deep', type: 'auto' as const },
      { source: 1, path: 'tags', type: 'ejson' as const },
    ];
    const tags = '[\n1,\n{"$date": "zz"}]';
    const at = async (line?: number) => {
      const target: ScanTarget = { kind: 'csvDocuments', fields };
      const result = await scan([row(['', tags, '{"b": 1}'], 40)], target, {
        columns: ['Gone', 'Tags', 'Id'],
        check: async ([text]) => {
          expect(text.split('\n')).toHaveLength(8);
          return [{ message: 'refused', line }];
        },
      });
      return result.issues[0];
    };
    const issue = { message: 'refused' };
    expect(await at(3)).toEqual({ row: 0, line: 40, column: 'Id', value: '{"b": 1}', issue });
    for (const line of [5, 6, 7]) expect(await at(line)).toEqual({ row: 0, line: 40, column: 'Tags', value: tags, issue });
    for (const line of [1, 2, 4, 8, undefined]) expect(await at(line)).toEqual({ row: 0, line: 40, issue });
  });

  test('a number a double field would change is tooPrecise', async () => {
    const result = await scan([row(['9007199254740993'], 2)], csvFields('double'));
    expect(result.issues).toEqual([{ row: 0, line: 2, column: 'a', value: '9007199254740993', issue: 'tooPrecise' }]);
  });

  test('a page with no valid document is not sent to the check', async () => {
    const run = setup(rowsOf(3, () => ['x']), csvFields('int32'));
    expect((await run.result)!.errorRows).toBe(3);
    expect(run.checked).toEqual([]);
  });

  test('a CSV check with a different number of answers rejects the scan', async () => {
    const run = setup(rowsOf(2, () => ['1']), csvFields('int32'), { check: async () => [null] });
    await expect(run.result).rejects.toBeInstanceOf(MessageError);
  });

  test('a check with a different number of answers rejects the scan', async () => {
    const run = setup(documentRows('{}', '{}'), { kind: 'jsonDocuments' }, { check: async () => [null] });
    await expect(run.result).rejects.toBeInstanceOf(MessageError);
  });

  test('a check message never repeats a whole long value', async () => {
    const digits = '9'.repeat(500);
    const long = `it says ${'so '.repeat(100)}`;
    const messages = [`${digits} is out of range for a double`, `not an id: "${long}" was given`];
    const result = await scan(documentRows('{}', '{}'), { kind: 'jsonDocuments' }, {
      check: async () => messages.map((message) => ({ message, line: 1 })),
    });
    const [number, quoted] = result.issues.map(({ issue }) => (issue as { message: string }).message);
    expect(number).toBe(`${'9'.repeat(80)} is out of range for a double`);
    expect(quoted.length).toBeLessThan(120);
    expect(quoted).toEndWith(' was given');
  });

  test('a JSON row without its text rejects the scan', async () => {
    await expect(setup([row([null], 1)], { kind: 'jsonDocuments' }).result).rejects.toBeInstanceOf(MessageError);
  });

  test('each sample row is the document at the same place', async () => {
    const fields = [{ source: 0, path: 'a', type: 'int32' as const }];
    const result = await scan(rowsOf(50, (i) => [i % 3 === 0 ? 'x' : String(i)]), { kind: 'csvDocuments', fields });
    expect(result.sample).toHaveLength(20);
    result.sample.forEach((sample, i) => {
      expect(JSON.parse(documentsOf(result)[i])).toEqual({ a: Number(sample.a) });
    });
  });

  test('a sample leaves out the fields its document does not have', async () => {
    const rows = [row([{ missing: true }, null, { number: '1.10' }, false], 1, { raw: '{}' })];
    const result = await scan(rows, { kind: 'jsonDocuments' }, { columns: ['a', 'b', 'c', 'd'] });
    expect(result.sample).toEqual([{ b: null, c: '1.10', d: 'false' }]);
  });

  test('every bad field of a CSV row is an issue with its column', async () => {
    const fields = [
      { source: 0, path: 'x.n', type: 'int32' as const },
      { source: 1, path: 'x.d', type: 'date' as const },
    ];
    const result = await scan([row(['one', 'today'], 4)], { kind: 'csvDocuments', fields }, { columns: ['N', 'D'] });
    expect(result.errorRows).toBe(1);
    expect(result.issues).toEqual([
      { row: 0, line: 4, column: 'N', value: 'one', issue: { message: 'Int32 must be a whole number.' } },
      {
        row: 0,
        line: 4,
        column: 'D',
        value: 'today',
        issue: { message: 'Date must be ISO 8601, like 2024-01-31 or 2024-01-31T12:00:00Z.' },
      },
    ]);
  });

  test('paths that clash reject the scan before a page is read', async () => {
    const fields = ['a', 'a.b'].map((path, source) => ({ source, path, type: 'auto' as const }));
    const run = setup([row(['1', '2'], 2)], { kind: 'csvDocuments', fields }, { columns: ['a', 'b'] });
    await expect(run.result).rejects.toBeInstanceOf(MessageError);
    expect(run.pages).toEqual([]);
  });
});
