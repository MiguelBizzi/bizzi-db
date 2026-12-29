import { describe, expect, test } from 'bun:test';
import type { ColumnDefinition, TableSchema } from '../../../types';
import type { ColumnDraft, NewTableColumn } from '../../schemaChange';
import {
  buildAddColumnSql,
  buildAlterColumnSql,
  buildCreateTableSql,
  buildDropColumnSql,
  buildDropTableSql,
  buildTruncateTableSql,
} from './tableDdl';

const types = [
  { id: 'nvarchar', label: 'nvarchar', sqlName: 'nvarchar', family: 'text' as const, params: 'length' as const, defaultLength: 50 },
  { id: 'int', label: 'int', sqlName: 'int', family: 'integer' as const, params: 'none' as const },
];

function column(overrides: Partial<ColumnDefinition> = {}): ColumnDefinition {
  return {
    name: 'email',
    type: 'nvarchar(50)',
    isNullable: true,
    isPrimary: false,
    isUnique: false,
    ...overrides,
  };
}

function draft(overrides: Partial<ColumnDraft> = {}): ColumnDraft {
  return {
    name: 'email',
    typeId: 'nvarchar',
    length: 50,
    nullable: true,
    unique: false,
    defaultValue: '',
    checkExpression: '',
    foreignKey: null,
    ...overrides,
  };
}

const table: TableSchema = {
  id: 'users',
  schema: 'dbo',
  name: 'users',
  rowCount: 0,
  sizeMb: 0,
  tags: [],
  createdAt: '',
  updatedAt: '',
  columns: [
    column({ name: 'id', type: 'int', isNullable: false, isPrimary: true, identity: { seed: 1, increment: 1 } }),
    column({ defaultConstraint: 'df_users_email' }),
  ],
  indexes: [
    { name: 'users_email', columns: ['email'], isUnique: false, type: 'nonclustered' },
  ],
};

describe('sqlserver table ddl', () => {
  test('quotes identifiers with brackets', () => {
    const id: NewTableColumn = {
      ...draft({ name: 'id', typeId: 'int', nullable: false }),
      primaryKey: true,
    };
    const sql = buildCreateTableSql({ schema: 'dbo', name: 'order' }, [id], types);
    expect(sql).toContain('[dbo].[order]');
    expect(sql).toContain('[id] int NOT NULL');
    expect(sql).toContain('PRIMARY KEY ([id])');
  });

  test('renames with sp_rename and restates type and nullability', () => {
    const sql = buildAlterColumnSql(
      table,
      column(),
      draft({ name: 'mail', length: 80, nullable: false }),
      types,
    );
    expect(sql).toContain('sp_rename');
    expect(sql).toContain("N'COLUMN'");
    expect(sql).toContain('ALTER COLUMN [mail] nvarchar(80) NOT NULL');
  });

  test('drops and recreates a named default around an alter', () => {
    const sql = buildAlterColumnSql(
      table,
      column({ defaultValue: '0', defaultConstraint: 'df_users_email' }),
      draft({ nullable: false, defaultValue: 'none' }),
      types,
    );
    expect(sql).toContain('DROP CONSTRAINT [df_users_email]');
    expect(sql).toContain('ALTER COLUMN [email] nvarchar(50) NOT NULL');
    expect(sql).toContain("ADD CONSTRAINT [df_users_email] DEFAULT (N'none') FOR [email]");
  });

  test('refuses to alter an identity column', () => {
    const sql = buildAlterColumnSql(
      table,
      column({ name: 'id', type: 'int', isNullable: false, identity: { seed: 1, increment: 1 } }),
      draft({ name: 'id', typeId: 'int', nullable: true }),
      types,
    );
    expect(sql).toBe('');
  });

  test('drops the default and indexes that depend on a column before the column', () => {
    const sql = buildDropColumnSql(table, 'email');
    const dropColumn = sql.indexOf('DROP COLUMN [email]');
    expect(sql.indexOf('DROP CONSTRAINT [df_users_email]')).toBeLessThan(dropColumn);
    expect(sql.indexOf('DROP INDEX [users_email]')).toBeLessThan(dropColumn);
    expect(sql).toContain('DROP INDEX [users_email] ON [dbo].[users]');
  });

  test('keeps ON UPDATE when a foreign key is recreated', () => {
    const sql = buildAlterColumnSql(
      table,
      column({
        name: 'organization_id',
        type: 'int',
        foreignKey: {
          targetSchema: 'dbo',
          targetTable: 'organizations',
          targetColumn: 'id',
          onDelete: 'NO ACTION',
          name: 'users_organization_id_fkey',
        },
      }),
      draft({
        name: 'organization_id',
        typeId: 'int',
        foreignKey: {
          targetSchema: 'dbo',
          targetTable: 'organizations',
          targetColumn: 'id',
          onDelete: 'CASCADE',
          onUpdate: 'CASCADE',
        },
      }),
      types,
    );
    expect(sql).toContain(
      'FOREIGN KEY ([organization_id]) REFERENCES [dbo].[organizations] ([id]) ON DELETE CASCADE ON UPDATE CASCADE',
    );
  });

  test('truncate and drop are schema-qualified', () => {
    expect(buildTruncateTableSql(table)).toBe('TRUNCATE TABLE [dbo].[users];');
    expect(buildDropTableSql(table)).toBe('DROP TABLE [dbo].[users];');
  });

  const withDefault = column({ defaultValue: "(N'new')", defaultConstraint: 'df_users_email' });

  test('a type change puts the default back', () => {
    const sql = buildAlterColumnSql(table, withDefault, draft({ length: 80, defaultValue: "(N'new')" }), types);
    expect(sql.split('\n')).toEqual([
      'ALTER TABLE [dbo].[users] DROP CONSTRAINT [df_users_email];',
      'ALTER TABLE [dbo].[users] ALTER COLUMN [email] nvarchar(80) NULL;',
      "ALTER TABLE [dbo].[users] ADD CONSTRAINT [df_users_email] DEFAULT ((N'new')) FOR [email];",
    ]);
  });

  test('a default cleared along with a type change stays gone', () => {
    const sql = buildAlterColumnSql(table, withDefault, draft({ length: 80, defaultValue: '' }), types);
    expect(sql).toContain('DROP CONSTRAINT [df_users_email]');
    expect(sql).not.toContain('ADD CONSTRAINT');
  });

  test.each([
    ['a constraint', { constraint: { name: 'uq_email', kind: 'unique' } }, 'ALTER TABLE [dbo].[users] DROP CONSTRAINT [uq_email];'],
    ['a plain index', {}, 'DROP INDEX [uq_email] ON [dbo].[users];'],
  ])('removing uniqueness held by %s', (_, extra, expected) => {
    const unique = {
      ...table,
      indexes: [{ name: 'uq_email', columns: ['email'], isUnique: true, type: 'nonclustered', ...extra }],
    } as TableSchema;
    expect(buildAlterColumnSql(unique, column({ isUnique: true }), draft({ unique: false }), types)).toBe(expected);
  });

  test.each([
    ['a constraint', { constraint: { name: 'uq_email', kind: 'unique' } }, 'ALTER TABLE [dbo].[users] DROP CONSTRAINT [uq_email];'],
    ['a plain index', {}, 'DROP INDEX [uq_email] ON [dbo].[users];'],
  ])('uniqueness held by %s is dropped before the type changes', (_, extra, drop) => {
    const unique = {
      ...table,
      indexes: [{ name: 'uq_email', columns: ['email'], isUnique: true, type: 'nonclustered', ...extra }],
    } as TableSchema;
    const current = column({ isUnique: true, defaultValue: "(N'new')", defaultConstraint: 'df_users_email' });
    const next = draft({ length: 20, unique: false, defaultValue: "(N'new')" });
    expect(buildAlterColumnSql(unique, current, next, types).split('\n')).toEqual([
      'ALTER TABLE [dbo].[users] DROP CONSTRAINT [df_users_email];',
      drop,
      'ALTER TABLE [dbo].[users] ALTER COLUMN [email] nvarchar(20) NULL;',
      "ALTER TABLE [dbo].[users] ADD CONSTRAINT [df_users_email] DEFAULT ((N'new')) FOR [email];",
    ]);
  });

  test.each(['[dbo].[fn]()', 'NEXT VALUE FOR [dbo].[seq]'])(
    'an unchanged %s default is put back as the server wrote it',
    (expression) => {
      const current = column({ defaultValue: expression, defaultConstraint: 'df_users_email' });
      const next = draft({ length: 80, defaultValue: expression });
      expect(buildAlterColumnSql(table, current, next, types).split('\n')).toEqual([
        'ALTER TABLE [dbo].[users] DROP CONSTRAINT [df_users_email];',
        'ALTER TABLE [dbo].[users] ALTER COLUMN [email] nvarchar(80) NULL;',
        `ALTER TABLE [dbo].[users] ADD CONSTRAINT [df_users_email] DEFAULT (${expression}) FOR [email];`,
      ]);
    },
  );

  test('a rename with a re-added default and removed uniqueness names the right column in each statement', () => {
    const unique = {
      ...table,
      indexes: [{ name: 'uq_email', columns: ['email'], isUnique: true, type: 'nonclustered' }],
    } as TableSchema;
    const current = column({ isUnique: true, defaultValue: "N'new'", defaultConstraint: 'df_users_email' });
    const next = draft({ name: 'mail', length: 20, unique: false, defaultValue: "N'new'" });
    expect(buildAlterColumnSql(unique, current, next, types).split('\n')).toEqual([
      "EXEC sp_rename N'[dbo].[users].[email]', N'mail', N'COLUMN';",
      'ALTER TABLE [dbo].[users] DROP CONSTRAINT [df_users_email];',
      'DROP INDEX [uq_email] ON [dbo].[users];',
      'ALTER TABLE [dbo].[users] ALTER COLUMN [mail] nvarchar(20) NULL;',
      "ALTER TABLE [dbo].[users] ADD CONSTRAINT [df_users_email] DEFAULT (N'new') FOR [mail];",
    ]);
  });

  const constrained = {
    unique: true,
    checkExpression: 'org_id > 0',
    foreignKey: { targetSchema: 'dbo', targetTable: 'orgs', targetColumn: 'id', onDelete: 'CASCADE' },
  };

  test('a new column keeps unique, check and foreign key', () => {
    const org = draft({ name: 'org_id', typeId: 'int', ...constrained });
    const clause = '[org_id] int NULL UNIQUE CHECK (org_id > 0) REFERENCES [dbo].[orgs] ([id]) ON DELETE CASCADE';
    expect(buildAddColumnSql(table, org, types)).toBe(`ALTER TABLE [dbo].[users] ADD ${clause};`);
    expect(buildCreateTableSql(table, [{ ...org, primaryKey: false }], types)).toContain(clause);
  });

  test('an edit adds a named check', () => {
    expect(buildAlterColumnSql(table, column(), draft({ checkExpression: "email <> ''" }), types)).toBe(
      "ALTER TABLE [dbo].[users] ADD CONSTRAINT [users_email_check] CHECK (email <> '');",
    );
  });

  test('dropping a primary key column drops its constraint first', () => {
    const keyed = {
      ...table,
      indexes: [{ name: 'pk_users', columns: ['id'], isUnique: true, isPrimary: true, type: 'clustered' }],
    } as TableSchema;
    expect(buildDropColumnSql(keyed, 'id').split('\n')).toEqual([
      'ALTER TABLE [dbo].[users] DROP CONSTRAINT [pk_users];',
      'ALTER TABLE [dbo].[users] DROP COLUMN [id];',
    ]);
  });
});
