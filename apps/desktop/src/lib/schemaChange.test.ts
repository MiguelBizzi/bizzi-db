import { describe, expect, test } from 'bun:test';
import { columnTypesFor } from '@db/database';
import type { ColumnDefinition, TableSchema } from '../types';
import {
  buildAddColumnSql,
  buildAlterColumnSql,
  buildCreateTableSql,
  buildDropColumnSql,
  buildDropTableSql,
  buildTableDdlPreview,
  buildTruncateTableSql,
} from './ddl/postgres/tableDdl';
import {
  alterWarnings,
  canConfirmDelete,
  draftFromColumn,
  emptyColumnDraft,
  emptyNewTableColumn,
  foreignKeyActions,
  formatColumnType,
  typeChangeRisk,
  uniqueIndexName,
  validateColumnDraft,
  validateNewTable,
  type ColumnDraft,
} from './schemaChange';
import { translatorFor } from '../i18n';
import { buildAlterColumnSql as buildMysqlAlter } from './ddl/mysql/tableDdl';
import { buildAlterColumnSql as buildSqlServerAlter } from './ddl/sqlserver/tableDdl';

const types = columnTypesFor('PostgreSQL')!;

function column(name: string, extras: Partial<ColumnDefinition> = {}): ColumnDefinition {
  return { name, type: 'text', ...extras };
}

function table(
  name: string,
  columns: ColumnDefinition[],
  extras: Partial<TableSchema> = {}
): TableSchema {
  return {
    id: `shop.${name}`,
    name,
    schema: 'shop',
    rowCount: 0,
    sizeMb: 0,
    tags: [],
    columns,
    indexes: [],
    createdAt: '',
    updatedAt: '',
    ...extras,
  };
}

function draft(extras: Partial<ColumnDraft> = {}): ColumnDraft {
  return {
    ...emptyColumnDraft(),
    name: 'nickname',
    typeId: 'text',
    ...extras,
  };
}

const organizations = table('organizations', [column('id', { type: 'bigint', isPrimary: true })]);
const users = table('users', [
  column('id', { type: 'bigint', isPrimary: true }),
  column('email', { type: 'text', isNullable: false, isUnique: true }),
]);

describe('formatColumnType', () => {
  test('applies varchar length and numeric precision/scale', () => {
    expect(formatColumnType(draft({ typeId: 'varchar', length: 100 }), types)).toBe('varchar(100)');
    expect(
      formatColumnType(draft({ typeId: 'numeric', precision: 12, scale: 4 }), types)
    ).toBe('numeric(12,4)');
    expect(formatColumnType(draft({ typeId: 'jsonb' }), types)).toBe('jsonb');
  });

  test('uses the custom type string as-is', () => {
    expect(
      formatColumnType(draft({ typeId: 'custom', customType: 'shop.user_role' }), types)
    ).toBe('shop.user_role');
  });
});

describe('validateColumnDraft', () => {
  test('requires a name, a type, and rejects duplicates', () => {
    expect(validateColumnDraft(draft({ name: '  ' }), users, types).name).toBeTruthy();
    expect(validateColumnDraft(draft({ name: 'email' }), users, types).name).toBeTruthy();
    expect(
      validateColumnDraft(draft({ name: 'email' }), users, types, { excludeName: 'email' }).name
    ).toBeUndefined();
    expect(validateColumnDraft(draft({ typeId: 'custom', customType: '' }), users, types).type).toBeTruthy();
  });

  test('requires varchar length and numeric precision', () => {
    expect(validateColumnDraft(draft({ typeId: 'varchar', length: 0 }), users, types).type).toBeTruthy();
    expect(
      validateColumnDraft(draft({ typeId: 'numeric', precision: 0, scale: 0 }), users, types).type
    ).toBeTruthy();
  });

  test('accepts a scale equal to the precision and rejects one above it', () => {
    const numeric = (scale: number) =>
      validateColumnDraft(draft({ typeId: 'numeric', precision: 5, scale }), users, types);
    expect(numeric(5)).toEqual({});
    expect(numeric(6)).toEqual({ type: 'Scale must be between 0 and precision' });
  });

  test('rejects a foreign key whose target does not exist', () => {
    const missing = validateColumnDraft(
      draft({
        foreignKey: {
          targetSchema: 'shop',
          targetTable: 'missing',
          targetColumn: 'id',
          onDelete: 'CASCADE',
        },
      }),
      users,
      types,
      { tables: [users, organizations] }
    );
    expect(missing.foreignKey).toBeTruthy();
    const ok = validateColumnDraft(
      draft({
        foreignKey: {
          targetSchema: 'shop',
          targetTable: 'organizations',
          targetColumn: 'id',
          onDelete: 'CASCADE',
        },
      }),
      users,
      types,
      { tables: [users, organizations] }
    );
    expect(ok.foreignKey).toBeUndefined();
  });
});

describe('buildAddColumnSql', () => {
  test('quotes schema, table, and column names including embedded quotes', () => {
    const sql = buildAddColumnSql(
      { schema: 'shop', name: 'we"ird' },
      draft({ name: 'a"b', typeId: 'integer' }),
      types
    );
    expect(sql).toBe('ALTER TABLE "shop"."we""ird" ADD COLUMN "a""b" integer;');
  });

  test('emits nullability, default, unique, check, and references', () => {
    const sql = buildAddColumnSql(
      users,
      draft({
        name: 'org_id',
        typeId: 'bigint',
        nullable: false,
        defaultValue: '0',
        unique: true,
        checkExpression: 'org_id > 0',
        foreignKey: {
          targetSchema: 'shop',
          targetTable: 'organizations',
          targetColumn: 'id',
          onDelete: 'CASCADE',
        },
      }),
      types
    );
    expect(sql).toBe(
      'ALTER TABLE "shop"."users" ADD COLUMN "org_id" bigint NOT NULL DEFAULT 0 UNIQUE CHECK (org_id > 0) REFERENCES "shop"."organizations" ("id") ON DELETE CASCADE;'
    );
  });
});

describe('buildDropColumnSql', () => {
  test('quotes identifiers and does not add CASCADE', () => {
    expect(buildDropColumnSql(users, 'email')).toBe(
      'ALTER TABLE "shop"."users" DROP COLUMN "email";'
    );
    expect(buildDropColumnSql({ schema: 's', name: 't"t' }, 'c"c')).toBe(
      'ALTER TABLE "s"."t""t" DROP COLUMN "c""c";'
    );
  });
});

describe('buildAlterColumnSql', () => {
  test('renames, changes type, nullability, and default as separate statements', () => {
    const current = column('bio', {
      type: 'text',
      isNullable: true,
      defaultValue: null,
    });
    const sql = buildAlterColumnSql(
      users,
      current,
      draft({
        name: 'about',
        typeId: 'varchar',
        length: 120,
        nullable: false,
        defaultValue: "'n/a'",
      }),
      types
    );
    expect(sql).toContain('ALTER TABLE "shop"."users" RENAME COLUMN "bio" TO "about";');
    expect(sql).toContain('ALTER COLUMN "about" TYPE varchar(120)');
    expect(sql).toContain('ALTER COLUMN "about" SET NOT NULL');
    expect(sql).toContain(`ALTER COLUMN "about" SET DEFAULT 'n/a'`);
  });

  test('drops a default and unique constraint; adds check and fk', () => {
    const current = column('email', {
      type: 'text',
      isNullable: false,
      isUnique: true,
      defaultValue: "'x'",
    });
    const withUnique = table('users', users.columns, {
      indexes: [{ name: 'users_email_key', columns: ['email'], isUnique: true, type: 'BTREE' }],
    });
    const sql = buildAlterColumnSql(
      withUnique,
      current,
      draft({
        name: 'email',
        typeId: 'text',
        nullable: false,
        defaultValue: '',
        unique: false,
        checkExpression: 'char_length(email) > 3',
        foreignKey: {
          targetSchema: 'shop',
          targetTable: 'organizations',
          targetColumn: 'id',
          onDelete: 'SET NULL',
        },
      }),
      types
    );
    expect(sql).toContain('ALTER COLUMN "email" DROP DEFAULT');
    expect(sql).toContain('DROP CONSTRAINT "users_email_key"');
    expect(sql).toContain('ADD CONSTRAINT "users_email_check" CHECK (char_length(email) > 3)');
    expect(sql).toContain(
      'ADD CONSTRAINT "users_email_fkey" FOREIGN KEY ("email") REFERENCES "shop"."organizations" ("id") ON DELETE SET NULL'
    );
  });

  const organizationKey = {
    targetSchema: 'shop',
    targetTable: 'organizations',
    targetColumn: 'id',
  };

  test('changing the delete rule replaces the foreign key', () => {
    const current = column('org_id', {
      type: 'integer',
      foreignKey: { ...organizationKey, name: 'users_org_fk', onDelete: 'NO ACTION' },
    });
    const next = draftFromColumn(current, types);
    next.foreignKey!.onDelete = 'CASCADE';
    expect(buildAlterColumnSql(users, current, next, types)).toBe(
      'ALTER TABLE "shop"."users" DROP CONSTRAINT "users_org_fk";\n' +
        'ALTER TABLE "shop"."users" ADD CONSTRAINT "users_org_fk" FOREIGN KEY ("org_id") REFERENCES "shop"."organizations" ("id") ON DELETE CASCADE;'
    );
  });

  test('a column gaining its first foreign key only adds it', () => {
    const current = column('org_id', { type: 'integer' });
    const next = draftFromColumn(current, types);
    next.foreignKey = { ...organizationKey, onDelete: 'CASCADE' };
    expect(buildAlterColumnSql(users, current, next, types)).toBe(
      'ALTER TABLE "shop"."users" ADD CONSTRAINT "users_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "shop"."organizations" ("id") ON DELETE CASCADE;'
    );
  });

  test('returns empty when nothing changed', () => {
    const current = column('email', { type: 'text', isNullable: true });
    const sql = buildAlterColumnSql(users, current, draftFromColumn(current, types), types);
    expect(sql).toBe('');
  });
});

describe('typeChangeRisk', () => {
  test('same family is safe; cross-family text is lossy; bool to uuid is incompatible', () => {
    expect(typeChangeRisk('varchar(255)', 'text')).toBe('safe');
    expect(typeChangeRisk('integer', 'bigint')).toBe('safe');
    expect(typeChangeRisk('character varying(40)', 'integer')).toBe('lossy');
    expect(typeChangeRisk('boolean', 'uuid')).toBe('incompatible');
    expect(typeChangeRisk('jsonb', 'integer')).toBe('incompatible');
    expect(typeChangeRisk('int', 'bigint')).toBe('safe');
    expect(typeChangeRisk('datetime(6)', 'timestamp')).toBe('safe');
    expect(typeChangeRisk('tinyint', 'varchar(20)')).toBe('lossy');
  });
});

describe('canConfirmDelete', () => {
  test('requires a trimmed case-sensitive match', () => {
    expect(canConfirmDelete('email', 'email')).toBe(true);
    expect(canConfirmDelete('  email  ', 'email')).toBe(true);
    expect(canConfirmDelete('Email', 'email')).toBe(false);
    expect(canConfirmDelete('', 'email')).toBe(false);
  });
});

describe('draftFromColumn / uniqueIndexName / alterWarnings', () => {
  test('maps introspected varchar and custom enum types', () => {
    const mapped = draftFromColumn(column('code', { type: 'character varying(40)' }), types);
    expect(mapped.typeId).toBe('varchar');
    expect(mapped.length).toBe(40);
    const role = draftFromColumn(column('role', { type: 'shop.user_role' }), types);
    expect(role.typeId).toBe('custom');
    expect(role.customType).toBe('shop.user_role');
  });

  test('finds a single-column unique index that is not the primary key', () => {
    const t = table('users', users.columns, {
      indexes: [
        { name: 'users_pkey', columns: ['id'], isUnique: true, type: 'BTREE' },
        { name: 'users_email_key', columns: ['email'], isUnique: true, type: 'BTREE' },
      ],
    });
    expect(uniqueIndexName(t, 'email')).toBe('users_email_key');
    expect(uniqueIndexName(t, 'id')).toBeUndefined();
  });

  test('warns on lossy type changes, tightening null, and dropping defaults', () => {
    const current = column('age', {
      type: 'text',
      isNullable: true,
      defaultValue: "'0'",
    });
    const warnings = alterWarnings(
      current,
      draft({ name: 'age', typeId: 'integer', nullable: false, defaultValue: '' }),
      types
    );
    expect(warnings.some((line) => /data loss|cannot be cast/i.test(line))).toBe(true);
    expect(warnings.some((line) => /NOT NULL/i.test(line))).toBe(true);
    expect(warnings.some((line) => /default/i.test(line))).toBe(true);
  });
});

describe('alterWarnings for a type change', () => {
  const warningsFor = (dialect: string, from: string, typeId: string) => {
    const current = column('value', { type: from });
    return alterWarnings(current, draft({ name: 'value', typeId }), columnTypesFor(dialect)!);
  };

  test('integer to decimal warns of data loss', () => {
    expect(warningsFor('MySQL', 'integer', 'decimal')).toEqual([
      'Changing from integer to decimal(10,2) may result in data loss or fail if values cannot be cast.',
    ]);
  });

  test.each([
    ['json', 'jsonb'],
    ['bytea', 'bytea'],
  ])('%s to %s stays in its family and does not warn', (from, to) => {
    expect(warningsFor('PostgreSQL', from, to)).toEqual([]);
  });
});

describe('buildTableDdlPreview', () => {
  test('quotes identifiers in CREATE TABLE and indexes', () => {
    const t = table(
      'users',
      [
        column('id', { type: 'bigint', isPrimary: true, isNullable: false }),
        column('email', { type: 'text', isNullable: false, defaultValue: "''" }),
      ],
      {
        indexes: [{ name: 'users_email_idx', columns: ['email'], isUnique: true, type: 'BTREE' }],
      }
    );
    const ddl = buildTableDdlPreview(t);
    expect(ddl).toContain('CREATE TABLE "shop"."users"');
    expect(ddl).toContain('"id" bigint PRIMARY KEY NOT NULL');
    expect(ddl).toContain(`"email" text NOT NULL DEFAULT ''`);
    expect(ddl).toContain('CREATE UNIQUE INDEX "users_email_idx" ON "shop"."users" USING BTREE ("email")');
  });

  test("uses the database's own index definition when known", () => {
    const definition = 'CREATE INDEX idx_lower ON shop.users USING btree (lower(email)) WHERE active';
    const t = table('users', [column('email')], {
      indexes: [{ name: 'idx_lower', columns: [], isUnique: false, type: 'BTREE', definition }],
    });
    expect(buildTableDdlPreview(t)).toContain(`${definition};`);
  });
});

describe('buildTruncateTableSql / buildDropTableSql', () => {
  test('quotes schema and table identifiers without CASCADE', () => {
    const users = table('users', [column('id')]);
    expect(buildTruncateTableSql(users)).toBe('TRUNCATE TABLE "shop"."users";');
    expect(buildDropTableSql(users)).toBe('DROP TABLE "shop"."users";');
  });

  test('escapes quotes inside identifiers', () => {
    const odd = table('we"ird', [column('id')], { schema: 'sch"ema' });
    expect(buildTruncateTableSql(odd)).toBe('TRUNCATE TABLE "sch""ema"."we""ird";');
    expect(buildDropTableSql(odd)).toBe('DROP TABLE "sch""ema"."we""ird";');
  });
});

describe('create table', () => {
  const col = (name: string, extras = {}) => ({ ...emptyNewTableColumn(), name, ...extras });

  test('builds CREATE TABLE with primary key', () => {
    const sql = buildCreateTableSql(
      { schema: 'public', name: 'users' },
      [
        col('id', { typeId: 'bigserial', nullable: false, primaryKey: true }),
        col('active', { typeId: 'boolean', defaultValue: 'true' }),
      ],
      types
    );
    expect(sql).toBe(
      'CREATE TABLE "public"."users" (\n  "id" bigserial NOT NULL,\n  "active" boolean DEFAULT true,\n  PRIMARY KEY ("id")\n);'
    );
  });

  test('validates name, duplicates and existing tables', () => {
    const existing = [table('users', [])].map((t) => ({ ...t, schema: 'shop' }));
    const result = validateNewTable(
      { schema: 'shop', name: 'users' },
      [col('a'), col('a')],
      types,
      existing
    );
    expect(result.table).toBeDefined();
    expect(result.columns[1].name).toBeDefined();
    expect(validateNewTable({ schema: 'shop', name: '' }, [], types, []).form).toBeDefined();
  });
});

describe('schema designer copy localized', () => {
  test('foreign key wording follows the glossary', () => {
    expect(translatorFor('pt-BR').t('schema.columnFields.foreignKey')).toBe('Chave estrangeira');
    expect(translatorFor('es').t('schema.columnFields.foreignKey')).toBe('Clave foránea');
    expect(foreignKeyActions(translatorFor('pt-BR').t)[0]!.label).toBe('Padrão');
  });
});

describe('schema validation localized', () => {
  test('column errors follow the locale', () => {
    const pt = translatorFor('pt-BR').t;
    expect(validateColumnDraft(emptyColumnDraft(), { columns: [] } as unknown as TableSchema, [], undefined, pt)).toMatchObject({
      name: 'Informe o nome da coluna',
      type: 'Selecione um tipo de dado',
    });
  });
});

const keyWithUpdateRule = {
  targetSchema: 'shop',
  targetTable: 'organizations',
  targetColumn: 'id',
  name: 'users_org_fk',
  onDelete: 'NO ACTION',
};

describe('replacing a foreign key keeps its ON UPDATE rule', () => {
  test.each([
    [
      'PostgreSQL',
      buildAlterColumnSql,
      'ALTER TABLE "shop"."users" DROP CONSTRAINT "users_org_fk";\n' +
        'ALTER TABLE "shop"."users" ADD CONSTRAINT "users_org_fk" FOREIGN KEY ("org_id") REFERENCES "shop"."organizations" ("id") ON DELETE CASCADE ON UPDATE CASCADE;',
    ],
    [
      'MySQL',
      buildMysqlAlter,
      'ALTER TABLE `shop`.`users` DROP FOREIGN KEY `users_org_fk`;\n' +
        'ALTER TABLE `shop`.`users` ADD CONSTRAINT `users_org_fk` FOREIGN KEY (`org_id`) REFERENCES `shop`.`organizations` (`id`) ON DELETE CASCADE ON UPDATE CASCADE;',
    ],
    [
      'SQLServer',
      buildSqlServerAlter,
      'ALTER TABLE [shop].[users] DROP CONSTRAINT [users_org_fk];\n' +
        'ALTER TABLE [shop].[users] ADD CONSTRAINT [users_org_fk] FOREIGN KEY ([org_id]) REFERENCES [shop].[organizations] ([id]) ON DELETE CASCADE ON UPDATE CASCADE;',
    ],
  ] as const)('%s', (dialect, build, expected) => {
    const current = column('org_id', {
      type: 'int',
      foreignKey: { ...keyWithUpdateRule, onUpdate: 'CASCADE' },
    });
    const dialectTypes = columnTypesFor(dialect)!;
    const next = draftFromColumn(current, dialectTypes);
    // Clearing the target and picking it again leaves the draft without the rule.
    next.foreignKey = { ...next.foreignKey!, onDelete: 'CASCADE', onUpdate: '' };
    expect(build(users, current, next, dialectTypes)).toBe(expected);
  });

  test.each([
    ['PostgreSQL', buildAlterColumnSql],
    ['MySQL', buildMysqlAlter],
  ] as const)('%s leaves out the default NO ACTION rule', (dialect, build) => {
    const current = column('org_id', {
      type: 'int',
      foreignKey: { ...keyWithUpdateRule, onUpdate: 'NO ACTION' },
    });
    const dialectTypes = columnTypesFor(dialect)!;
    const next = draftFromColumn(current, dialectTypes);
    next.foreignKey!.onDelete = 'CASCADE';
    expect(build(users, current, next, dialectTypes)).not.toContain('ON UPDATE');
  });

  test('SQL Server leaves out NO ACTION after the target is picked again', () => {
    const current = column('org_id', {
      type: 'int',
      foreignKey: { ...keyWithUpdateRule, onUpdate: 'NO ACTION' },
    });
    const dialectTypes = columnTypesFor('SQLServer')!;
    const next = draftFromColumn(current, dialectTypes);
    next.foreignKey = { ...next.foreignKey!, onDelete: 'CASCADE', onUpdate: '' };
    expect(buildSqlServerAlter(users, current, next, dialectTypes)).toBe(
      'ALTER TABLE [shop].[users] DROP CONSTRAINT [users_org_fk];\n' +
        'ALTER TABLE [shop].[users] ADD CONSTRAINT [users_org_fk] FOREIGN KEY ([org_id]) REFERENCES [shop].[organizations] ([id]) ON DELETE CASCADE;'
    );
  });

  test('SQL Server does not recreate a key over a rule the form cannot show', () => {
    const current = column('org_id', {
      type: 'int',
      foreignKey: { ...keyWithUpdateRule, onUpdate: 'CASCADE' },
    });
    const dialectTypes = columnTypesFor('SQLServer')!;
    const next = draftFromColumn(current, dialectTypes);
    next.foreignKey!.onUpdate = '';
    expect(buildSqlServerAlter(users, current, next, dialectTypes)).toBe('');
  });
});

describe('a foreign key over several columns', () => {
  const key = (targetColumn: string, name: string, composite?: boolean) => ({
    targetSchema: 'shop',
    targetTable: 'members',
    targetColumn,
    onDelete: 'NO ACTION',
    name,
    composite,
  });
  const notes = table('notes', [
    // Also in a single-column key, which is the one it reports.
    column('tenant_id', { type: 'int', foreignKey: key('id', 'notes_tenant_fk') }),
    column('member_id', { type: 'int', foreignKey: key('id', 'notes_member_fk', true) }),
    column('owner_id', { type: 'int', foreignKey: key('id', 'notes_owner_fk') }),
  ]);
  const members = table('members', [column('tenant_id'), column('id')]);
  const message = 'This foreign key covers several columns. Change it in a SQL query.';

  const errorsFor = (dialect: string, name: string, edit: (next: ColumnDraft) => void) => {
    const dialectTypes = columnTypesFor(dialect)!;
    const next = draftFromColumn(notes.columns.find((c) => c.name === name)!, dialectTypes);
    edit(next);
    return validateColumnDraft(next, notes, dialectTypes, {
      excludeName: name,
      tables: [notes, members],
    });
  };

  describe.each(['PostgreSQL', 'MySQL', 'SQLServer'])('%s', (dialect) => {
    test('cannot be changed or removed from one column', () => {
      const changed = errorsFor(dialect, 'member_id', (next) => {
        next.foreignKey!.onDelete = 'CASCADE';
      });
      expect(changed).toEqual({ foreignKey: message });
      const retargeted = errorsFor(dialect, 'member_id', (next) => {
        next.foreignKey!.targetColumn = 'tenant_id';
      });
      expect(retargeted).toEqual({ foreignKey: message });
      const removed = errorsFor(dialect, 'member_id', (next) => {
        next.foreignKey = null;
      });
      expect(removed).toEqual({ foreignKey: message });
    });

    test('does not block other edits to its columns', () => {
      const errors = errorsFor(dialect, 'member_id', (next) => {
        next.typeId = 'custom';
        next.customType = 'bigint';
        next.name = 'member';
        next.foreignKey!.onUpdate = '';
      });
      expect(errors).toEqual({});
    });

    test('leaves single-column keys editable', () => {
      for (const name of ['tenant_id', 'owner_id']) {
        const errors = errorsFor(dialect, name, (next) => {
          next.foreignKey!.onDelete = 'CASCADE';
        });
        expect(errors).toEqual({});
      }
    });
  });
});
