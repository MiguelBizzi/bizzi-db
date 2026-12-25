import { describe, expect, test } from 'bun:test';
import type { ColumnDefinition, TableSchema } from '../../types';
import { autoMap, mappableColumns, mappingIssues, unfilledRequired } from './mapping';

function table(...columns: (string | ColumnDefinition)[]): TableSchema {
  return {
    id: 'public.t',
    name: 't',
    schema: 'public',
    rowCount: 0,
    sizeMb: 0,
    tags: [],
    columns: columns.map((c) => (typeof c === 'string' ? { name: c, type: 'text' } : c)),
    indexes: [],
    createdAt: '',
    updatedAt: '',
  };
}

describe('autoMap', () => {
  test('exact names win over loose ones', () => {
    expect(autoMap(['Name', 'name'], table('name'))).toEqual([null, 'name']);
  });

  test('matches ignoring case, accents, spaces, _ and -', () => {
    expect(autoMap(['E-mail Address', 'Código'], table('codigo', 'email_address'))).toEqual([
      'email_address',
      'codigo',
    ]);
  });

  test('takes the first unclaimed column in table order', () => {
    expect(autoMap(['USER ID', 'UserId'], table('user_id', 'userid'))).toEqual(['user_id', 'userid']);
  });

  test('never maps two file columns to one', () => {
    expect(autoMap(['id', 'id', 'ID'], table('id'))).toEqual(['id', null, null]);
  });

  test('leaves a name that is only separators alone', () => {
    expect(autoMap(['', ' - '], table('_'))).toEqual([null, null]);
  });

  test('skips generated and rowversion columns, keeps identity', () => {
    const t = table(
      { name: 'id', type: 'int', identity: { seed: 1, increment: 1 } },
      { name: 'total', type: 'int', generated: 'a + b' },
      { name: 'version', type: 'rowversion' }
    );
    expect(mappableColumns(t).map((c) => c.name)).toEqual(['id']);
    expect(autoMap(['id', 'total', 'version'], t)).toEqual(['id', null, null]);
  });
});

describe('mappingIssues', () => {
  test('reports nothing mapped and duplicates', () => {
    expect(mappingIssues([null, null])).toEqual([{ kind: 'nothingMapped' }]);
    expect(mappingIssues(['a', 'b', 'a', 'a', null])).toEqual([{ kind: 'duplicate', column: 'a' }]);
    expect(mappingIssues(['a', null])).toEqual([]);
  });
});

describe('unfilledRequired', () => {
  test('leaves out columns with a default', () => {
    const t = table(
      { name: 'filled', type: 'text', isNullable: false },
      { name: 'needed', type: 'text', isNullable: false },
      { name: 'defaulted', type: 'text', isNullable: false, defaultValue: "'x'" },
      { name: 'identity', type: 'int', isNullable: false, identity: { seed: 1, increment: 1 } },
      { name: 'computed', type: 'int', isNullable: false, generated: '1' },
      { name: 'optional', type: 'text' }
    );
    expect(unfilledRequired(['filled'], t)).toEqual(['needed']);
  });
});
