import { describe, expect, test } from 'bun:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RoutineDefinition, TableSchema } from '../../../types';
import { planScript, type DdlResult } from '../types';
import { planRoutineChange, routineDraftFrom } from './routineDdl';
import { planViewChange, viewDraftFrom } from './viewDdl';

interface ModuleCase {
  name: string;
  /** The text a user ran to create the object. */
  create: string;
  body: string;
  editedBody: string;
  /** Reads one value, `n`, from the object in `{schema}`. */
  call: string;
  before: number;
  after: number;
  /** What introspection returns for a routine. Absent for a view. */
  routine?: Pick<RoutineDefinition, 'kind' | 'parameters' | 'returnType' | 'securityDefiner'>;
}

const CASES: ModuleCase[] = [
  {
    name: 'zz_edit_view',
    create:
      'CREATE VIEW dbo.zz_edit_view AS -- the first id\nSELECT 1 AS n WHERE 1 = 1;',
    body: '-- the first id\nSELECT 1 AS n WHERE 1 = 1;',
    editedBody: '-- the first id\nSELECT 2 AS n WHERE 1 = 1',
    call: 'SELECT n FROM {schema}.zz_edit_view',
    before: 1,
    after: 2,
  },
  {
    name: 'zz_edit_try',
    create:
      'CREATE PROCEDURE dbo.zz_edit_try @a int, @n int OUTPUT WITH EXECUTE AS OWNER AS\nBEGIN TRY\n  SET @n = @a / 0;\nEND TRY\nBEGIN CATCH\n  SET @n = 1;\nEND CATCH',
    body: 'BEGIN TRY\n  SET @n = @a / 0;\nEND TRY\nBEGIN CATCH\n  SET @n = 1;\nEND CATCH',
    editedBody: 'BEGIN TRY\n  SET @n = @a / 0;\nEND TRY\nBEGIN CATCH\n  SET @n = 2;\nEND CATCH',
    call: 'DECLARE @n int EXEC {schema}.zz_edit_try 5, @n OUTPUT SELECT @n AS n',
    before: 1,
    after: 2,
    routine: {
      kind: 'procedure',
      parameters: [
        { name: '@a', dataType: 'int', mode: 'in' },
        { name: '@n', dataType: 'int', mode: 'out' },
      ],
      securityDefiner: true,
    },
  },
  {
    name: 'zz_edit_two',
    create:
      'create proc [dbo].[zz_edit_two] (@a AS [nvarchar](20)) as\nBEGIN\n  SET NOCOUNT ON;\nEND\nSELECT LEN(@a) AS n;',
    body: 'BEGIN\n  SET NOCOUNT ON;\nEND\nSELECT LEN(@a) AS n;',
    editedBody: 'BEGIN\n  SET NOCOUNT ON;\nEND\nSELECT LEN(@a) + 1 AS n',
    call: "EXEC {schema}.zz_edit_two N'abc'",
    before: 3,
    after: 4,
    routine: {
      kind: 'procedure',
      parameters: [{ name: '@a', dataType: 'nvarchar(20)', mode: 'in' }],
      securityDefiner: false,
    },
  },
  {
    name: 'zz_edit_plain',
    create: 'CREATE PROC dbo.zz_edit_plain AS SET NOCOUNT ON; SELECT 1 AS n',
    body: 'SET NOCOUNT ON; SELECT 1 AS n',
    editedBody: 'SET NOCOUNT ON; SELECT 2 AS n',
    call: 'EXEC {schema}.zz_edit_plain',
    before: 1,
    after: 2,
    routine: { kind: 'procedure', parameters: [], securityDefiner: false },
  },
  {
    name: 'zz_edit_scalar',
    create:
      'CREATE FUNCTION dbo.zz_edit_scalar(@n decimal(10, 2)) RETURNS int AS\n/* doubles */\nBEGIN\n  RETURN @n * 2;\nEND',
    body: '/* doubles */\nBEGIN\n  RETURN @n * 2;\nEND',
    editedBody: '/* doubles */\nBEGIN\n  RETURN @n * 3;\nEND',
    call: 'SELECT {schema}.zz_edit_scalar(2) AS n',
    before: 4,
    after: 6,
    routine: {
      kind: 'function',
      parameters: [{ name: '@n', dataType: 'decimal(10,2)', mode: 'in' }],
      returnType: 'int',
      securityDefiner: false,
    },
  },
];

interface Change {
  body?: string;
  schema?: string;
  name?: string;
}

function plan({ name, routine }: ModuleCase, body: string, change: Change, schema = 'dbo'): DdlResult {
  if (!routine) {
    const view = { schema, name, viewSql: body } as TableSchema;
    const draft = viewDraftFrom(view);
    return planViewChange(view, {
      ...draft,
      schema: change.schema ?? draft.schema,
      name: change.name ?? draft.name,
      definition: change.body ?? draft.definition,
    });
  }
  const original = { schema, name, returnsSet: false, ...routine } as RoutineDefinition;
  return planRoutineChange(original, body, { ...routineDraftFrom(original, body), ...change });
}

function script(result: DdlResult): string {
  if (!result.ok) throw new Error(result.reason);
  return planScript(result, 'SQLServer');
}

describe('sqlserver module edits', () => {
  test.each(CASES)('$name untouched stages nothing', (item) => {
    const result = plan(item, item.body, {});
    expect(result.ok && result.mode).toBe('none');
  });

  // The live test `a_plain_module_can_be_edited_and_moved` runs the same file live. Set UPDATE_MODULE_EDITS to rewrite it.
  test('are the scripts the live test runs', () => {
    const path = join(import.meta.dir, '../../../../../../crates/mssql/tests/fixtures/module_edits.json');
    const edits = CASES.map((item) => ({
      ...item,
      edit: script(plan(item, item.body, { body: item.editedBody })),
      move: script(plan(item, item.editedBody, { schema: 'sales' })),
      brokenMove: script(plan(item, item.editedBody, { schema: 'sales', body: 'SELECT 1 +' })),
      moveBackRenamed: script(
        plan(item, item.editedBody, { schema: 'dbo', name: `${item.name}_new` }, 'sales')
      ),
    }));
    if (process.env.UPDATE_MODULE_EDITS) writeFileSync(path, `${JSON.stringify(edits, null, 2)}\n`);
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(edits);
  });
});
