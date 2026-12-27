import { describe, expect, test } from 'bun:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { dialectModule } from '@db/database';
import type { ImportCell } from '@db/shared';
import type { ColumnDefinition, DatabaseDialect, TableSchema } from '../../types';
import { qualify } from '../dialectQuote';
import { convertCell, type InsertValue } from './convertCell';
import { CHARS_PER_INSERT, InsertScriptBuilder, ROWS_PER_INSERT } from './importSql';

function table(columns: ColumnDefinition[], schema = 'public', name = 't'): TableSchema {
  return {
    id: `${schema}.${name}`,
    name,
    schema,
    rowCount: 0,
    sizeMb: 0,
    tags: [],
    columns,
    indexes: [],
    createdAt: '',
    updatedAt: '',
  };
}

const text = (v: string): InsertValue => ({ k: 'text', v });
const identity = { seed: 1, increment: 1 };

function build(dialect: DatabaseDialect, rows: InsertValue[][], columns = ['a']) {
  const builder = new InsertScriptBuilder(
    table(columns.map((name) => ({ name, type: 'text' }))),
    columns,
    dialect
  );
  for (const row of rows) builder.add(row);
  return builder.finish();
}

const only = (dialect: DatabaseDialect, value: InsertValue) =>
  build(dialect, [[value]]).statements[0].split('VALUES\n')[1];

describe('InsertScriptBuilder', () => {
  test('writes one row per line', () => {
    expect(build('PostgreSQL', [[text('1'), text('2')], [{ k: 'null' }, { k: 'default' }]], ['a', 'b c']).statements).toEqual([
      'INSERT INTO "public"."t" ("a", "b c") VALUES\n(\'1\', \'2\'),\n(NULL, DEFAULT);',
    ]);
  });

  test('quotes for each engine', () => {
    const value = text("O'Brien\\");
    expect(only('PostgreSQL', value)).toBe("(E'O''Brien\\\\');");
    expect(only('Supabase', value)).toBe("(E'O''Brien\\\\');");
    expect(only('MySQL', value)).toBe("(_utf8mb4 X'4F27427269656E5C');");
    expect(only('SQLServer', value)).toBe("(N'O''Brien\\');");
  });

  test('a value without a backslash is a plain literal, and MySQL encodes one with it as UTF-8', () => {
    expect(only('PostgreSQL', text("O'Brien"))).toBe("('O''Brien');");
    expect(only('MySQL', text("O'Brien"))).toBe("('O''Brien');");
    expect(only('MySQL', text('é\\😀'))).toBe("(_utf8mb4 X'C3A95CF09F9880');");
  });

  test('ordinary edits keep their literals', () => {
    expect(dialectModule('PostgreSQL')!.quoteLiteral('a\\')).toBe("'a\\'");
    expect(dialectModule('PostgreSQL')!.byteaLiteral('41')).toBe("'\\x41'");
    expect(dialectModule('MySQL')!.quoteLiteral('a\\')).toBe("'a\\\\'");
  });

  test('text that looks like hex stays text', () => {
    expect(only('PostgreSQL', text('\\x41'))).toBe("(E'\\\\x41');");
    expect(only('MySQL', text('\\x41'))).toBe("(_utf8mb4 X'5C783431');");
    expect(only('SQLServer', text('\\x41'))).toBe("(N'\\x41');");
  });

  test('hex, bits, bool, null and default', () => {
    const row: InsertValue[] = [
      { k: 'hex', v: 'DEAD' },
      { k: 'bits', v: '101' },
      { k: 'bool', v: true },
      { k: 'null' },
      { k: 'default' },
    ];
    const values = (dialect: DatabaseDialect, cells = row) =>
      build(dialect, [cells], cells.map((_, i) => `c${i}`)).statements[0].split('VALUES\n')[1];
    expect(values('PostgreSQL')).toBe("(E'\\\\xDEAD', B'101', TRUE, NULL, DEFAULT);");
    expect(values('MySQL')).toBe("(X'DEAD', B'101', TRUE, NULL, DEFAULT);");
    // SQL Server has no bit strings: its `bit` is a boolean.
    expect(values('SQLServer', row.filter((value) => value.k !== 'bits'))).toBe('(0xDEAD, 1, NULL, DEFAULT);');
  });

  test('1,001 rows make 3 statements', () => {
    const rows = Array.from({ length: 1001 }, (_, i) => [text(String(i))]);
    const { statements } = build('PostgreSQL', rows);
    expect(statements.map((s) => s.split('\n').length - 1)).toEqual([ROWS_PER_INSERT, ROWS_PER_INSERT, 1]);
    expect(statements[2]).toBe('INSERT INTO "public"."t" ("a") VALUES\n(\'1000\');');
  });

  test('a statement closes before 1,000,000 characters', () => {
    const header = 'INSERT INTO "public"."t" ("a") VALUES\n'.length;
    // Two of these rows make a statement of exactly CHARS_PER_INSERT characters.
    const half = (CHARS_PER_INSERT - header - ',\n;'.length) / 2 - "('')".length;
    const exact = build('PostgreSQL', [[text('x'.repeat(Math.floor(half)))], [text('x'.repeat(Math.ceil(half)))]]);
    expect(exact.statements.map((s) => s.length)).toEqual([CHARS_PER_INSERT]);
    const over = build('PostgreSQL', [[text('x'.repeat(Math.ceil(half)))], [text('x'.repeat(Math.ceil(half) + 1))]]);
    expect(over.statements).toHaveLength(2);
  });

  test('a row longer than the ceiling is a statement of its own', () => {
    const long = text('x'.repeat(CHARS_PER_INSERT));
    const { statements } = build('PostgreSQL', [[text('a')], [long], [text('b')]]);
    expect(statements).toHaveLength(3);
    expect(statements[1].length).toBeGreaterThan(CHARS_PER_INSERT);
  });

  test('no rows make no statements', () => {
    expect(build('PostgreSQL', []).statements).toEqual([]);
  });

  test('identityInsert only when an identity column is mapped on an engine with identityColumns', () => {
    const t = table([{ name: 'id', type: 'int', identity }, { name: 'a', type: 'text' }]);
    const flag = (columns: string[], dialect: DatabaseDialect) =>
      new InsertScriptBuilder(t, columns, dialect).finish().identityInsert;
    expect(flag(['id', 'a'], 'SQLServer')).toBe(true);
    expect(flag(['a'], 'SQLServer')).toBe(false);
    expect(flag(['id'], 'PostgreSQL')).toBe(false);
  });
});

type Field = {
  name: string;
  type: string;
  sql?: string;
  extras?: Partial<ColumnDefinition>;
  cells: [ImportCell, ImportCell];
};

const MISSING: ImportCell = { missing: true };
const ODD = 'it\'s "odd" name';
const NAME =
  'O\'Brien\\ said; \\\nGO\nnext \\\r\ncr \\\rtwo \\\\\rrun \\\r\r\nbare\\\r mid \\\r\r\nlast\\\r\n';
const DOC = { json: '{"a": "O\'Brien\\\\", "n": 9007199254740993}' };

const field = (name: string, type: string, first: ImportCell, rest: Partial<Field> = {}): Field => ({
  name,
  type,
  cells: [first, null],
  ...rest,
});

/** The columns every engine gets; `types` is what introspection reports, `sql` what differs in DDL. */
function fields(types: {
  id: Partial<Field>;
  flag: string;
  at: Partial<Field> & { type: string };
  text: Partial<Field> & { type: string };
  doc: Partial<Field> & { type: string };
  data: Partial<Field> & { type: string };
  extra: Field[];
}): Field[] {
  const { text: long } = types;
  return [
    { name: 'id', type: 'int', cells: [{ number: '10' }, { number: '11' }], ...types.id },
    field('big', 'bigint', { number: '9007199254740993' }),
    field('amount', 'decimal(30,4)', '12345678901234567.8901'),
    field('ratio', 'decimal(20,6)', { number: '1.5e-3' }),
    field('flag', types.flag, true),
    field('at', types.at.type, '2026-03-04T05:06:07.123Z', types.at),
    { ...long, name: 'name', type: long.type, cells: [NAME, 'GO'] },
    field('code', long.type, '\\x41', { sql: long.sql }),
    field('doc', types.doc.type, DOC, types.doc),
    field('data', types.data.type, '0xDEADBEEF', types.data),
    field(ODD, long.type, 'quoted', { sql: long.sql }),
    field('made', 'varchar(10)', MISSING, {
      sql: "varchar(10) DEFAULT 'auto'",
      extras: { defaultValue: "'auto'" },
      cells: [MISSING, MISSING],
    }),
    field('empty_day', 'date', null),
    ...types.extra,
  ];
}

const POSTGRES_FIELDS = fields({
  id: {},
  flag: 'boolean',
  at: { type: 'timestamp without time zone' },
  text: { type: 'text' },
  doc: { type: 'jsonb' },
  data: { type: 'bytea' },
  extra: [field('tags', 'text[]', { json: '["a b","c\\"d","e\\\\f"]' })],
});

const FIXTURES: Record<string, { schema: string; fields: Field[] }> = {
  PostgreSQL: { schema: 'public', fields: POSTGRES_FIELDS },
  Supabase: { schema: 'public', fields: POSTGRES_FIELDS },
  MySQL: {
    schema: 'shop',
    fields: fields({
      id: {},
      flag: 'tinyint(1)',
      at: { type: 'datetime(3)' },
      text: { type: 'text' },
      doc: { type: 'json' },
      data: { type: 'varbinary(16)' },
      extra: [],
    }),
  },
  SQLServer: {
    schema: 'dbo',
    fields: fields({
      id: { sql: 'int IDENTITY(1,1)', extras: { identity } },
      flag: 'bit',
      at: { type: 'datetime' },
      text: { type: 'nvarchar(max)' },
      doc: { type: 'nvarchar(max)' },
      data: { type: 'varbinary(16)' },
      extra: [
        field('born', 'datetime', '2026-03-04'),
        field('price', 'money', { number: '-1.2345e3' }),
        field('most', 'money', '922337203685477.5807'),
        field('guid', 'uniqueidentifier', null),
      ],
    }),
  },
};

function script(dialect: DatabaseDialect, name = 'import_check', list = FIXTURES[dialect].fields) {
  const { schema } = FIXTURES[dialect];
  const meta = dialectModule(dialect)!;
  const columns = list.map(({ name, type, extras }) => ({ name, type, ...extras }));
  const target = table(columns, schema, name);
  const builder = new InsertScriptBuilder(target, columns.map((c) => c.name), dialect);
  for (const row of [0, 1]) {
    builder.add(
      columns.map((column, i) => {
        const result = convertCell(list[i].cells[row], column, { dialect, emptyAsNull: false, format: 'json' });
        if ('issue' in result) throw new Error(`${dialect} ${column.name}: ${result.issue}`);
        return result.value;
      })
    );
  }
  const { statements, identityInsert } = builder.finish();
  const qualified = qualify(dialect, schema, name);
  const wrapped = identityInsert
    ? [`SET IDENTITY_INSERT ${qualified} ON;`, ...statements, `SET IDENTITY_INSERT ${qualified} OFF;`]
    : statements;
  const definitions = list.map((f) => `${meta.quoteIdent(f.name)} ${f.sql ?? f.type}`);
  return {
    create: `CREATE TABLE ${qualified} (\n  ${definitions.join(',\n  ')}\n);`,
    insert: wrapped.join(meta.scriptSeparator),
  };
}

const PATH = 'C:\\temp';
const HOSTILE = "\\' || (SELECT 1)) -- ";
const TRAILING = 'ends with \\';

const backslashFields = (types: { doc: string; data: string; extra: Field[] }): Field[] => [
  { name: 'id', type: 'int', cells: [{ number: '1' }, { number: '2' }] },
  field('path', 'varchar(20)', PATH),
  field('hostile', 'text', HOSTILE),
  field('ending', 'text', TRAILING),
  field('doc', types.doc, { json: JSON.stringify({ path: PATH, hostile: HOSTILE, trailing: TRAILING }) }),
  field('data', types.data, '0x5C27'),
  ...types.extra,
];

/** Engines whose sessions can change what a backslash in a literal means. */
const BACKSLASH_FIELDS: Record<string, Field[]> = {
  PostgreSQL: backslashFields({
    doc: 'jsonb',
    data: 'bytea',
    extra: [field('tags', 'text[]', { json: JSON.stringify([PATH, HOSTILE, TRAILING]) })],
  }),
  MySQL: backslashFields({
    doc: 'json',
    data: 'varbinary(16)',
    extra: [
      field('kind', "enum('a\\b','c')", 'a\\b', {
        sql: "enum(X'615C62','c')",
        extras: { enumValues: ['a\\b', 'c'] },
      }),
    ],
  }),
};

describe('import scripts', () => {
  // The live tests named `import_script_…` run the same file. Set UPDATE_IMPORT_SCRIPTS to rewrite it.
  test('are the scripts the live tests run', () => {
    const path = join(import.meta.dir, '../../../../../crates/core/tests/fixtures/import_scripts.json');
    const scripts = Object.fromEntries(
      Object.keys(FIXTURES).map((name) => {
        const d = name as DatabaseDialect;
        const list = BACKSLASH_FIELDS[d];
        return [d, { ...script(d), ...(list && { backslashes: script(d, 'import_backslashes', list) }) }];
      })
    );
    if (process.env.UPDATE_IMPORT_SCRIPTS) writeFileSync(path, `${JSON.stringify(scripts, null, 2)}\n`);
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(scripts);
  });
});
