import { describe, expect, test } from 'bun:test';
import { translatorFor } from '../i18n';
import type { QueryExecutionResult } from '../types';
import {
  appliedSummary,
  insertedRowResult,
  loggedRowsText,
  resultTabLabel,
  rowStatementResults,
  scriptFailureNote,
  statementOutcome,
} from './statementOutcome';

function result(query: string, extra: Partial<QueryExecutionResult> = {}): QueryExecutionResult {
  return { id: 'r', query, timestamp: '', executionTimeMs: 1, rows: [], affectedRows: 0, ...extra };
}

const message = (query: string, extra?: Partial<QueryExecutionResult>) =>
  statementOutcome(result(query, extra)).message;

describe('statementOutcome for writes', () => {
  test('names what happened to the rows', () => {
    expect(message('UPDATE t SET a = 1', { affectedRows: 12 })).toBe('12 rows updated');
    expect(message('DELETE FROM t', { affectedRows: 1 })).toBe('1 row deleted');
    expect(message('insert into t values (1)', { affectedRows: 1200 })).toBe('1,200 rows inserted');
  });

  test('warns when no row matched', () => {
    const outcome = statementOutcome(result('UPDATE t SET a = 1 WHERE id = 99'));
    expect(outcome.message).toBe('No rows matched. Nothing was changed.');
    expect(outcome.tone).toBe('warning');
    expect(message('DELETE FROM t WHERE id = 99')).toBe('No rows matched. Nothing was changed.');
    expect(message('INSERT INTO t SELECT * FROM u')).toBe('No rows inserted');
  });

  test('tells rows that already had the value from rows not found', () => {
    expect(message('UPDATE t SET a = 1', { affectedRows: 0, matchedRows: 3 })).toBe(
      '3 rows matched, 0 changed',
    );
    expect(message('UPDATE t SET a = 1', { affectedRows: 2, matchedRows: 3 })).toBe(
      '3 rows matched, 2 changed',
    );
    expect(message('UPDATE t SET a = 1', { affectedRows: 3, matchedRows: 3 })).toBe('3 rows updated');
  });

  test('does not call an upsert an insert', () => {
    expect(
      message('INSERT INTO t VALUES (1) ON DUPLICATE KEY UPDATE a = 2', { affectedRows: 2 }),
    ).toBe('2 rows affected');
    expect(message('REPLACE INTO t VALUES (1)', { affectedRows: 2 })).toBe('2 rows affected');
    expect(
      message('INSERT INTO t VALUES (1) ON CONFLICT (id) DO UPDATE SET a = 2', { affectedRows: 1 }),
    ).toBe('1 row inserted or updated');
    expect(message('MERGE INTO t USING s ON 1 = 1', { affectedRows: 4 })).toBe('4 rows affected');
  });

  test('finds the statement after comments and common table expressions', () => {
    expect(message('-- update\n/* x */ DELETE FROM t', { affectedRows: 2 })).toBe('2 rows deleted');
    expect(
      message("WITH a AS (SELECT 'delete' FROM b) UPDATE t SET x = 1", { affectedRows: 2 }),
    ).toBe('2 rows updated');
  });

  test('keeps the grid for a write that returns rows', () => {
    const outcome = statementOutcome(
      result('UPDATE t SET a = 1 RETURNING id', { affectedRows: 1, rows: [{ id: 1 }] }),
    );
    expect(outcome.returnsRows).toBe(true);
    expect(outcome.message).toBe('1 row updated');
    expect(statementOutcome(result('UPDATE t SET a = 1', { affectedRows: 1 })).returnsRows).toBe(false);
  });

  test('accepts a result without rows', () => {
    expect(message('UPDATE t SET a = 1', { rows: undefined, affectedRows: 1 })).toBe('1 row updated');
  });
});

describe('statementOutcome for queries', () => {
  test('counts the whole result, not the loaded page', () => {
    const paged = { rows: [{ a: 1 }], pageSize: 1, totalRows: 120, affectedRows: 120 };
    expect(message('SELECT * FROM t', paged)).toBe('120 rows');
    expect(message('SELECT * FROM t', { ...paged, totalRows: undefined })).toBe('1 row loaded');
    expect(message('SHOW TABLES', { rows: [{ a: 1 }] })).toBe('1 row');
  });

  test('an empty query is not a warning', () => {
    const outcome = statementOutcome(result('SELECT * FROM t'));
    expect(outcome).toMatchObject({ message: 'No rows returned', tone: 'neutral', returnsRows: true });
  });

  test('SELECT INTO returns nothing', () => {
    expect(message('SELECT * INTO copy FROM t')).toBe('Statement completed');
  });
});

describe('statementOutcome for other statements', () => {
  test('names the object', () => {
    expect(message('CREATE TABLE t (id int)')).toBe('Table created');
    expect(message('CREATE OR REPLACE VIEW v AS SELECT 1')).toBe('View created');
    expect(message('CREATE UNIQUE INDEX i ON t (a)')).toBe('Index created');
    expect(message('CREATE MATERIALIZED VIEW v AS SELECT 1')).toBe('Materialized view created');
    expect(message('ALTER TABLE t ADD b int')).toBe('Table altered');
    expect(message('DROP FUNCTION f')).toBe('Function dropped');
    expect(message('TRUNCATE t')).toBe('Table truncated');
  });

  test('does not claim more than the server said', () => {
    expect(message('CREATE TABLE IF NOT EXISTS t (id int)')).toBe('Table created, or it already existed');
    expect(message('DROP TABLE IF EXISTS t')).toBe('Table dropped, if it existed');
    expect(message('VACUUM t')).toBe('Statement completed');
    expect(message('CALL p()', { affectedRows: 2 })).toBe('2 rows affected');
  });

  test('covers transactions', () => {
    expect(message('BEGIN')).toBe('Transaction started');
    expect(message('START TRANSACTION')).toBe('Transaction started');
    expect(message('COMMIT')).toBe('Transaction committed');
    expect(message('ROLLBACK')).toBe('Transaction rolled back');
    expect(message('ROLLBACK TO SAVEPOINT a')).toBe('Rolled back to savepoint');
    expect(message('BEGIN TRY SELECT 1 END TRY')).toBe('Statement completed');
  });
});

describe('resultTabLabel', () => {
  test('pairs the statement with its count', () => {
    expect(resultTabLabel(result('UPDATE t SET a = 1', { affectedRows: 12 }))).toBe('UPDATE · 12 rows');
    expect(resultTabLabel(result('SELECT 1', { rows: [{ a: 1 }] }))).toBe('SELECT · 1 row');
    expect(resultTabLabel(result('CREATE TABLE t (id int)'))).toBe('CREATE TABLE');
    expect(resultTabLabel(result('UPDATE t SET a = 1', { error: 'boom' }))).toBe('UPDATE · failed');
    expect(resultTabLabel(result('', { error: 'boom' }))).toBe('Statement · failed');
  });

  test('counts matched rows, as the outcome panel does', () => {
    expect(
      resultTabLabel(result('UPDATE t SET a = 1', { affectedRows: 0, matchedRows: 2 })),
    ).toBe('UPDATE · 2 rows');
  });
});

describe('insertedRowResult', () => {
  const insert = result('INSERT INTO t VALUES (9999)', { affectedRows: 1 });

  test('is the INSERT when SQL Server needs IDENTITY_INSERT around it', () => {
    const script = [
      result('SET IDENTITY_INSERT [dbo].[users] ON'),
      insert,
      result('SET IDENTITY_INSERT [dbo].[users] OFF'),
    ];
    expect(insertedRowResult(script)).toEqual(insert);
  });

  test('is the only statement otherwise', () => {
    expect(insertedRowResult([insert])).toEqual(insert);
    expect(insertedRowResult([])).toBeUndefined();
  });
});

describe('loggedRowsText', () => {
  test('states the stored count without interpreting zero', () => {
    expect(loggedRowsText('UPDATE t SET a = 1', 0)).toBe('0 rows updated');
    expect(loggedRowsText('SELECT 1', 3)).toBe('3 rows');
    expect(loggedRowsText('CREATE TABLE t (id int)', 0)).toBeNull();
    expect(loggedRowsText('BEGIN', 0)).toBeNull();
  });
});

describe('scriptFailureNote', () => {
  const ok = (query: string) => result(query, { affectedRows: 1 });
  const failed = result('UPDATE x', { error: 'boom' });

  test('counts the statements that did not run', () => {
    expect(scriptFailureNote([ok('UPDATE a'), failed], 4, true)).toBe(
      '2 later statements did not run.',
    );
    expect(scriptFailureNote([failed], 2, true)).toBe('1 later statement did not run.');
  });

  test('says when the open transaction was rolled back', () => {
    expect(scriptFailureNote([ok('BEGIN'), ok('UPDATE a'), failed], 4, true)).toBe(
      '1 later statement did not run. The transaction was rolled back, so its earlier changes were not kept.',
    );
    expect(
      scriptFailureNote([ok('BEGIN'), ok('UPDATE a'), ok('COMMIT'), failed], 4, true),
    ).toBeUndefined();
  });

  test('DDL that commits means a rollback does not undo what came before it', () => {
    const script = [ok('BEGIN'), ok('UPDATE a'), ok('CREATE TABLE t (id int)'), failed];
    expect(scriptFailureNote(script, 4, false)).toBeUndefined();
    expect(scriptFailureNote(script, 4, true)).toContain('rolled back');
  });

  test('is absent for a success or a lone failure', () => {
    expect(scriptFailureNote([ok('UPDATE a')], 1, false)).toBeUndefined();
    expect(scriptFailureNote([failed], 1, false)).toBeUndefined();
  });
});

describe('rowStatementResults', () => {
  test('skips what opens the transaction and the schema changes after the rows', () => {
    const update = result('UPDATE t SET a = 1');
    const script = [
      result('SET XACT_ABORT ON'),
      result('BEGIN TRANSACTION'),
      update,
      result('DROP TABLE u'),
      result('COMMIT TRANSACTION'),
    ];
    expect(rowStatementResults(script, 1)).toEqual([update]);
    expect(rowStatementResults(script, 0)).toEqual([]);
  });

  test('does not count IDENTITY_INSERT as a row statement', () => {
    const insert = result('INSERT INTO t VALUES (7)', { affectedRows: 1 });
    const update = result('UPDATE t SET a = 1', { affectedRows: 1 });
    const script = [
      result('SET XACT_ABORT ON'),
      result('BEGIN TRANSACTION'),
      result('SET IDENTITY_INSERT [dbo].[t] ON'),
      insert,
      result('SET IDENTITY_INSERT [dbo].[t] OFF'),
      update,
      result('DROP TABLE u'),
      result('COMMIT TRANSACTION'),
    ];
    expect(rowStatementResults(script, 2)).toEqual([insert, update]);
  });
});

describe('SET statements in a script', () => {
  test('only IDENTITY_INSERT is left out of the row statements', () => {
    const xactAbort = result('SET XACT_ABORT ON');
    const insert = result('INSERT INTO t VALUES (7)', { affectedRows: 1 });
    const script = [
      result('BEGIN TRANSACTION'),
      xactAbort,
      result('SET IDENTITY_INSERT [dbo].[t] ON'),
      insert,
    ];
    expect(rowStatementResults(script, 2)).toEqual([xactAbort, insert]);
  });
});

describe('appliedSummary', () => {
  test('adds rows up by what happened to them', () => {
    expect(
      appliedSummary([
        result('BEGIN'),
        result('INSERT INTO t VALUES (1)', { affectedRows: 1 }),
        result('UPDATE t SET a = 1', { affectedRows: 1 }),
        result('UPDATE t SET a = 2', { affectedRows: 0, matchedRows: 1 }),
        result('DELETE FROM t', { affectedRows: 1 }),
        result('COMMIT'),
      ]),
    ).toEqual({ message: '1 row inserted, 2 rows updated, 1 row deleted', tone: 'success' });
  });

  test('warns about changes whose row is gone', () => {
    expect(
      appliedSummary([
        result('UPDATE t SET a = 1', { affectedRows: 1 }),
        result('DELETE FROM t WHERE id = 9'),
      ]),
    ).toEqual({
      message: '1 row updated. 1 change found no matching row, so it had no effect.',
      tone: 'warning',
    });
    expect(appliedSummary([result('UPDATE t SET a = 1'), result('DELETE FROM t')]).message).toBe(
      '2 changes found no matching row, so they had no effect.',
    );
  });

  test('includes table and schema changes', () => {
    expect(appliedSummary([result('BEGIN'), result('TRUNCATE t'), result('COMMIT')]).message).toBe(
      '1 table truncated',
    );
    expect(appliedSummary([result('UPDATE t SET a = 1', { affectedRows: 1 })], 2).message).toBe(
      '1 row updated, 2 schema changes applied',
    );
    expect(appliedSummary([], 1).message).toBe('1 schema change applied');
  });
});

describe('translated outcomes', () => {
  test('agree in gender and number', () => {
    const { t } = translatorFor('pt-BR');
    const say = (query: string, extra?: Partial<QueryExecutionResult>) =>
      statementOutcome(result(query, extra), t).message;
    expect(say('UPDATE t SET a = 1', { affectedRows: 1200 })).toBe('1.200 linhas atualizadas');
    expect(say('DELETE FROM t', { affectedRows: 1 })).toBe('1 linha excluída');
    expect(say('CREATE TABLE t (id int)')).toBe('Tabela criada');
    expect(say('DROP INDEX IF EXISTS i')).toBe('Índice excluído, se existia');
  });
});
