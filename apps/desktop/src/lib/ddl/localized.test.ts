import { describe, expect, test } from 'bun:test';
import type { IndexDefinition, RoutineDefinition, TableSchema } from '../../types';
import { translatorFor } from '../../i18n';
import { objectDdlFor } from './registry';
import { planScript, type DdlResult, type IndexContext } from './types';

const pt = translatorFor('pt-BR').t;
const es = translatorFor('es').t;
const en = translatorFor('en').t;
const DIALECTS = ['PostgreSQL', 'MySQL', 'SQLServer'] as const;

function table(): TableSchema {
  return {
    id: 'shop.orders',
    name: 'orders',
    schema: 'shop',
    rowCount: 0,
    sizeMb: 0,
    tags: [],
    columns: [
      { name: 'id', type: 'bigint', isPrimary: true },
      { name: 'user_id', type: 'bigint' },
    ],
    indexes: [],
    createdAt: '',
    updatedAt: '',
  };
}

const ctx = (): IndexContext => ({ table: table(), tables: [table()] });

function statements(result: DdlResult, dialect: (typeof DIALECTS)[number]): string {
  return result.ok ? planScript(result, dialect) : `refused: ${result.reason}`;
}

describe('index validation reads in the user language', () => {
  test('PostgreSQL', () => {
    const ddl = objectDdlFor('PostgreSQL')!;
    const empty = { ...ddl.emptyIndexDraft(table()) };
    expect(ddl.validateIndex(empty, ctx(), undefined, en)).toEqual([
      'Index name is required.',
      'Add at least one column or expression.',
    ]);
    expect(ddl.validateIndex(empty, ctx(), undefined, pt)).toEqual([
      'O nome do índice é obrigatório.',
      'Adicione pelo menos uma coluna ou expressão.',
    ]);
    expect(ddl.validateIndex(empty, ctx(), undefined, es)).toEqual([
      'El nombre del índice es obligatorio.',
      'Agrega al menos una columna o expresión.',
    ]);
  });

  test('a constraint-backed index names its constraint kind in the user language', () => {
    const ddl = objectDdlFor('PostgreSQL')!;
    const managed = {
      name: 'orders_pkey',
      columns: ['id'],
      isUnique: true,
      type: 'btree',
      constraint: { kind: 'primary', name: 'orders_pkey' },
    } as IndexDefinition;
    const refusal = ddl.dropIndex(managed, table(), { concurrently: false }, pt);
    expect(refusal.ok).toBe(false);
    expect(refusal.ok ? '' : refusal.reason).toBe(
      'Este índice garante a restrição (chave primária) "orders_pkey". Altere-a com ALTER TABLE … DROP/ADD CONSTRAINT.'
    );
    expect(ddl.dropIndex(managed, table(), { concurrently: false }, es).ok).toBe(false);
  });

  test('MySQL and SQL Server', () => {
    const mysql = objectDdlFor('MySQL')!;
    const sqlServer = objectDdlFor('SQLServer')!;
    expect(mysql.validateIndex(mysql.emptyIndexDraft(table()), ctx(), undefined, pt)[0]).toBe('O nome é obrigatório.');
    expect(sqlServer.validateIndex(sqlServer.emptyIndexDraft(table()), ctx(), undefined, es)[0]).toBe(
      'El nombre es obligatorio.'
    );
  });
});

describe('routine and view validation reads in the user language', () => {
  test.each(DIALECTS)('%s', (dialect) => {
    const ddl = objectDdlFor(dialect)!;
    const routine = { ...ddl.emptyRoutineDraft('shop', 'function'), body: '' };
    expect(ddl.validateRoutine(routine, pt)).toContain('O nome é obrigatório.');
    expect(ddl.validateRoutine(routine, es)).toContain('El nombre es obligatorio.');
    const view = ddl.emptyViewDraft('shop');
    expect(ddl.validateView(view, pt)).toContain('O nome é obrigatório.');
    expect(ddl.validateView(view, es)).toContain('El nombre es obligatorio.');
  });
});

describe('warnings are translated while the SQL is not', () => {
  test('a PostgreSQL index build', () => {
    const ddl = objectDdlFor('PostgreSQL')!;
    const draft = {
      ...ddl.emptyIndexDraft(table()),
      name: 'orders_user_id_idx',
      keys: [{ kind: 'column' as const, value: 'user_id', descending: false, nulls: 'default' as const, opclass: '', collation: '' }],
    };
    const english = ddl.createIndex(draft, ctx(), en);
    const portuguese = ddl.createIndex(draft, ctx(), pt);
    expect(english.ok && english.warnings).toEqual([
      'Building the index blocks writes to the table until it finishes. Use CONCURRENTLY on busy tables.',
    ]);
    expect(portuguese.ok && portuguese.warnings).toEqual([
      'Construir o índice bloqueia gravações na tabela até terminar. Use CONCURRENTLY em tabelas movimentadas.',
    ]);
  });

  test('MySQL commits DDL immediately', () => {
    const ddl = objectDdlFor('MySQL')!;
    const result = ddl.dropRoutine({ kind: 'function', schema: 'shop', name: 'f' } as RoutineDefinition, es);
    expect(result.ok && result.warnings).toEqual(['MySQL confirma este DDL de inmediato. No se puede deshacer.']);
  });
});

describe('generated SQL is identical in every language', () => {
  test.each(DIALECTS)('%s indexes, routines and views', (dialect) => {
    const ddl = objectDdlFor(dialect)!;
    const index = {
      ...ddl.emptyIndexDraft(table()),
      name: 'orders_user_id_idx',
      keys: [{ kind: 'column' as const, value: 'user_id', descending: false, nulls: 'default' as const, opclass: '', collation: '' }],
    };
    const routine = {
      ...ddl.emptyRoutineDraft('shop', 'function'),
      name: 'fn',
      returns: { kind: 'type' as const, type: 'int', setOf: false },
      body: dialect === 'PostgreSQL' ? 'BEGIN RETURN 1; END;' : 'BEGIN RETURN 1; END',
    };
    const view = { ...ddl.emptyViewDraft('shop'), name: 'v', definition: 'SELECT 1' };
    const outputs = [en, pt, es].map((t) =>
      [
        statements(ddl.createIndex(index, ctx(), t), dialect),
        statements(ddl.createRoutine(routine, t), dialect),
        statements(ddl.createView(view, t), dialect),
      ].join('\n---\n')
    );
    expect(outputs[1]).toBe(outputs[0]);
    expect(outputs[2]).toBe(outputs[0]);
    expect(outputs[0]).not.toContain('refused');
  });
});
