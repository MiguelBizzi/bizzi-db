import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ColumnDefinition, DatabaseDialect, TableSchema } from '../types';
import { flattenPending, emptyPending, sqlForDelete, sqlForUpdateRow, stageCellUpdate, stageRowDeletes } from './pendingChanges';

interface CellScript {
  schema: string;
  columns: ColumnDefinition[];
  rows: Record<string, unknown>[];
  edit: Record<string, unknown>;
  update: string;
  delete: string;
}

// The live tests named `cells_round_trip` read `rows` from each engine and run the same SQL.
const PATH = join(import.meta.dir, '../../../../crates/core/tests/fixtures/cell_scripts.json');
const SCRIPTS: Record<string, Record<string, CellScript>> = JSON.parse(readFileSync(PATH, 'utf8'));

function tableOf(name: string, { schema, columns }: CellScript): TableSchema {
  return {
    id: `${schema}.${name}`,
    name,
    schema,
    rowCount: 0,
    sizeMb: 0,
    tags: [],
    columns: columns.map((column, i) => ({ ...column, isPrimary: i === 0 })),
    indexes: [],
    createdAt: '',
    updatedAt: '',
  };
}

describe('SQL for edited cells is what the live tests run', () => {
  for (const [name, tables] of Object.entries(SCRIPTS)) {
    const dialect = name as DatabaseDialect;
    for (const [tableName, script] of Object.entries(tables)) {
      const table = tableOf(tableName, script);
      const [row] = script.rows;
      const key = row[script.columns[0].name];

      test(`${name} ${tableName} update`, () => {
        const pending = Object.entries(script.edit).reduce(
          (staged, [column, value]) => stageCellUpdate(staged, key, column, row[column], value),
          emptyPending()
        );
        const [bundle] = flattenPending({ [table.id]: pending }, [table]);
        expect(sqlForUpdateRow(bundle, bundle.updateRows[0], dialect)).toBe(script.update);
      });

      test(`${name} ${tableName} delete`, () => {
        const pending = stageRowDeletes(emptyPending(), table, [key], script.rows);
        const [bundle] = flattenPending({ [table.id]: pending }, [table]);
        expect(sqlForDelete(bundle, bundle.deletes[0], dialect)).toBe(script.delete);
      });
    }
  }
});
