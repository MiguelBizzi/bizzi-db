import type { DatabaseDialect } from '@db/shared';
import type { DocumentEngineMeta, EngineMeta } from './engines';
import { mysqlPaths, postgresPaths, sqlServerPaths } from './jsonPaths';
import { MONGODB } from './mongo';
import { MYSQL_OBJECTS, POSTGRES_OBJECTS, SQLSERVER_OBJECTS, type ObjectCapabilities } from './objects';
import { supabaseDialect } from './supabase';

export { sharedPoolerProject } from './supabase';

export type {
  ConnectionParamSpec,
  DocumentCapabilities,
  DocumentEngineMeta,
  EndpointIssue,
  EngineMeta,
  EngineNouns,
  Paradigm,
} from './engines';
export { MONGODB } from './mongo';
export { jsonPath, type JsonPath, type PathExpression, type PathTarget } from './jsonPaths';
export {
  columnTypesFor,
  type ColumnTypeDef,
  type ColumnTypeFamily,
  type ColumnTypeParams,
} from './columnTypes';
export {
  indexMethod,
  methodSupportsInclude,
  MYSQL_OBJECTS,
  POSTGRES_OBJECTS,
  SQLSERVER_OBJECTS,
  storageParamsFor,
  versionAtLeast,
  type IndexCapabilities,
  type IndexMethodSpec,
  type ObjectCapabilities,
  type RoutineCapabilities,
  type StorageParamSpec,
} from './objects';

/** What the product may offer for an engine. False hides the control. */
export interface EngineCapabilities {
  transactionalDdl: boolean;
  materializedViews: boolean;
  routineOverloading: boolean;
  orReplaceRoutines: boolean;
  partialIndexes: boolean;
  /** `CONCURRENTLY` on Postgres, `ALGORITHM=INPLACE` on MySQL. */
  onlineIndexBuild: boolean;
  explainPlanTree: boolean;
  routines: boolean;
  /** The connection's database field may be blank (MySQL lists every schema). */
  emptyDatabaseAllowed: boolean;
  dollarQuotes: boolean;
  hashComments: boolean;
  backtickIdents: boolean;
  /** `ILIKE`. When false, case-insensitive match is `LOWER(col) LIKE LOWER(pattern)`. */
  ilike: boolean;
  /** Postgres `INVALID` indexes. MySQL has no such state. */
  invalidIndexes: boolean;
  /** Identifiers are quoted with `[` `]`. */
  bracketIdents: boolean;
  /** Scripts separate batches with a client directive such as `GO`. */
  batchSeparator: boolean;
  /** Columns can be IDENTITY. The property cannot be added or removed with ALTER COLUMN. */
  identityColumns: boolean;
  /** Row level security and policies can be managed per table. */
  rowSecurity: boolean;
  /** The engine reports a project overview. */
  platformOverview: boolean;
  /**
   * A foreign key may report its target in another case than the catalog lists it. MySQL with
   * `lower_case_table_names` 1 or 2 ignores case, and with 2 it keeps the case the `REFERENCES`
   * clause was written in.
   */
  caseInsensitiveNames: boolean;
}

/** What a column type stores that its name does not say. Values past these limits are changed silently. */
export interface StorageRules {
  /** `tinyint` holds negative numbers unless it is `unsigned`. */
  signedTinyint: boolean;
  /** Bits of a `float` declared without a precision. */
  bareFloatBits: 32 | 64;
  /** Significant digits a 32-bit float gives back. Unset means all that its bits hold. */
  floatDigits?: number;
  /** Decimals of `money`. */
  moneyScale: number;
  /** Digits of a second that a time type declared without a precision keeps. */
  secondDigits: number;
  /**
   * `datetime` keeps 1/300 of a second and refuses more than three digits, so nearly every fraction
   * is rounded by design.
   */
  coarseDatetime: boolean;
}

/** The SQL a dialect speaks. DDL builders and column types are looked up by it. */
export type SqlFamily = 'PostgreSQL' | 'MySQL' | 'SQLServer';

export interface DialectMeta extends EngineMeta {
  paradigm: 'relational';
  family: SqlFamily;
  /** Schema suggested when creating an object. */
  defaultSchema: string;
  formatterLanguage: 'postgresql' | 'mysql' | 'transactsql';
  /** `@codemirror/lang-sql` dialect. */
  editorDialect: 'PostgreSQL' | 'MySQL' | 'MSSQL';
  quoteIdent: (name: string) => string;
  quoteLiteral: (value: string) => string;
  booleanLiteral: (value: boolean) => string;
  /** Statement used for `INSERT` of a row with no columns. */
  emptyInsert: string;
  /** A `\x` hex payload from a binary cell, as a SQL literal. */
  byteaLiteral: (hex: string) => string;
  /** Whether cells of a column type are bytes, shown as hex. */
  isBinaryType: (type: string) => boolean;
  /** How hex is written in a cell of a binary column. The first group is the digits. */
  hexCell: RegExp;
  /**
   * `quoteLiteral` and `byteaLiteral` for text from a file. They mean the same whatever the session
   * does with a backslash, which `standard_conforming_strings` and `NO_BACKSLASH_ESCAPES` change.
   */
  importLiteral: (value: string) => string;
  importByteaLiteral: (hex: string) => string;
  storage: StorageRules;
  /** `ON DELETE` choices. MySQL has no `SET DEFAULT`. */
  foreignKeyActions: { value: string; label: string }[];
  defaultPresets: { label: string; sql: string }[];
  /** Wrapped around a multi-statement script the app builds. */
  transaction: { begin: string; commit: string };
  /** Page clause. Offset 0 may be omitted when the engine allows it. */
  limitClause: (limit: number, offset: number) => string;
  /** Case-insensitive match. `columnSql` and `patternSql` are already quoted. */
  caseInsensitiveLike: (columnSql: string, patternSql: string) => string;
  /** SQL a new editor tab shows when no table is open. */
  emptyEditorSql: string;
  /** Creating a table must name a schema (MySQL databases). */
  requiresSchemaOnCreate: boolean;
  /** Expression inserted for the "current time" field action. */
  currentTimestamp: string;
  /** Joins statements of one plan. `GO` keeps each batch legal on its own. */
  scriptSeparator: string;
  /** The page clause is illegal unless the statement already has ORDER BY. */
  pagingRequiresOrder: boolean;
  /** Max rows in one INSERT … VALUES. Unset means one statement for the whole export. */
  insertChunkSize?: number;
  objects: ObjectCapabilities;
  capabilities: EngineCapabilities;
}

export type DialectModule = DialectMeta;

function binaryTypes(...names: string[]): (type: string) => boolean {
  const known = new Set(names);
  return (type) => known.has(type.replace(/\(.*$/, '').trim().toLowerCase());
}

const BACKSLASH_HEX = /^\\x([0-9a-f]*)$/i;

function quoteSqlLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

/** MySQL string literals treat `\` as an escape unless NO_BACKSLASH_ESCAPES is on. */
function quoteMysqlLiteral(value: string): string {
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "''")}'`;
}

function escapeStringLiteral(value: string): string {
  if (!value.includes('\\')) return quoteSqlLiteral(value);
  return `E'${value.replace(/\\/g, '\\\\').replace(/'/g, "''")}'`;
}

/** Without the character set MySQL reads the hex as binary, which a JSON column refuses. */
function mysqlHexTextLiteral(value: string): string {
  if (!value.includes('\\')) return quoteMysqlLiteral(value);
  const hex = Array.from(new TextEncoder().encode(value), (byte) => byte.toString(16).padStart(2, '0'));
  return `_utf8mb4 X'${hex.join('').toUpperCase()}'`;
}

const FOREIGN_KEY_ACTIONS = [
  { value: '', label: 'Default' },
  { value: 'NO ACTION', label: 'NO ACTION' },
  { value: 'RESTRICT', label: 'RESTRICT' },
  { value: 'CASCADE', label: 'CASCADE' },
  { value: 'SET NULL', label: 'SET NULL' },
];

function quoteSqlIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

function quoteMysqlIdent(name: string): string {
  return `\`${name.replace(/`/g, '``')}\``;
}

function quoteBracketIdent(name: string): string {
  return `[${name.replace(/]/g, ']]')}]`;
}

/**
 * SQL Server drops a backslash that ends a line inside a literal, along with a following LF or CRLF
 * but not a bare CR. Doubling what it drops leaves one of each.
 */
function quoteNationalLiteral(value: string): string {
  const kept = value.replace(/\\(?:(\r?\n)|(?=\r))/g, (_, eol = '') => `\\\\${eol}${eol}`);
  return `N'${kept.replace(/'/g, "''")}'`;
}

function limitOffset(limit: number, offset: number): string {
  return offset > 0 ? `LIMIT ${limit} OFFSET ${offset}` : `LIMIT ${limit}`;
}

const SQL_TRANSACTION = { begin: 'BEGIN;', commit: 'COMMIT;' };

const POSTGRES_PRESETS = [
  { label: 'NULL', sql: 'NULL' },
  { label: 'CURRENT_TIMESTAMP', sql: 'CURRENT_TIMESTAMP' },
  { label: 'now()', sql: 'now()' },
  { label: 'gen_random_uuid()', sql: 'gen_random_uuid()' },
  { label: 'true', sql: 'true' },
  { label: 'false', sql: 'false' },
];

const MYSQL_PRESETS = [
  { label: 'NULL', sql: 'NULL' },
  { label: 'CURRENT_TIMESTAMP', sql: 'CURRENT_TIMESTAMP' },
  { label: '(UUID())', sql: '(UUID())' },
  { label: 'TRUE', sql: 'TRUE' },
  { label: 'FALSE', sql: 'FALSE' },
];

const RELATIONAL_NOUNS = {
  namespace: 'Schema',
  container: 'Table',
  containers: 'Tables',
  record: 'Row',
  records: 'Rows',
};

const NATIVE_DIALECTS: Record<SqlFamily, DialectMeta> = {
  PostgreSQL: {
    id: 'PostgreSQL',
    paradigm: 'relational',
    family: 'PostgreSQL',
    supported: true,
    databaseOptional: false,
    connectionParams: [],
    nouns: RELATIONAL_NOUNS,
    label: 'PostgreSQL',
    defaultPort: 5432,
    defaultUser: 'postgres',
    defaultDatabase: 'postgres',
    defaultSchema: 'public',
    defaultSsl: false,
    uriSchemes: ['postgres', 'postgresql'],
    formatterLanguage: 'postgresql',
    editorDialect: 'PostgreSQL',
    quoteIdent: quoteSqlIdent,
    quoteLiteral: quoteSqlLiteral,
    pathExpressions: postgresPaths(quoteSqlIdent, quoteSqlLiteral),
    booleanLiteral: (value) => (value ? 'TRUE' : 'FALSE'),
    emptyInsert: 'DEFAULT VALUES',
    byteaLiteral: (hex) => `'\\x${hex}'`,
    isBinaryType: binaryTypes('bytea'),
    hexCell: BACKSLASH_HEX,
    importLiteral: escapeStringLiteral,
    importByteaLiteral: (hex) => escapeStringLiteral(`\\x${hex}`),
    storage: { signedTinyint: false, bareFloatBits: 64, moneyScale: 2, secondDigits: 6, coarseDatetime: false },
    foreignKeyActions: [...FOREIGN_KEY_ACTIONS, { value: 'SET DEFAULT', label: 'SET DEFAULT' }],
    defaultPresets: POSTGRES_PRESETS,
    transaction: SQL_TRANSACTION,
    limitClause: limitOffset,
    caseInsensitiveLike: (column, pattern) => `CAST(${column} AS text) ILIKE ${pattern} ESCAPE '\\'`,
    emptyEditorSql: 'SELECT * FROM pg_catalog.pg_tables LIMIT 50;',
    requiresSchemaOnCreate: false,
    currentTimestamp: 'now()',
    scriptSeparator: '\n',
    pagingRequiresOrder: false,
    objects: POSTGRES_OBJECTS,
    capabilities: {
      transactionalDdl: true,
      materializedViews: true,
      routineOverloading: true,
      orReplaceRoutines: true,
      partialIndexes: true,
      onlineIndexBuild: true,
      explainPlanTree: true,
      routines: true,
      emptyDatabaseAllowed: false,
      dollarQuotes: true,
      hashComments: false,
      backtickIdents: false,
      ilike: true,
      invalidIndexes: true,
      bracketIdents: false,
      batchSeparator: false,
      identityColumns: false,
      rowSecurity: false,
      platformOverview: false,
      caseInsensitiveNames: false,
    },
  },
  MySQL: {
    id: 'MySQL',
    paradigm: 'relational',
    family: 'MySQL',
    supported: true,
    databaseOptional: true,
    connectionParams: [],
    nouns: RELATIONAL_NOUNS,
    label: 'MySQL',
    defaultPort: 3306,
    defaultUser: 'root',
    defaultDatabase: '',
    defaultSchema: '',
    defaultSsl: false,
    uriSchemes: ['mysql', 'mysql2'],
    formatterLanguage: 'mysql',
    editorDialect: 'MySQL',
    quoteIdent: quoteMysqlIdent,
    quoteLiteral: quoteMysqlLiteral,
    pathExpressions: mysqlPaths(quoteMysqlIdent, quoteMysqlLiteral),
    booleanLiteral: (value) => (value ? 'TRUE' : 'FALSE'),
    emptyInsert: '() VALUES ()',
    byteaLiteral: (hex) => `X'${hex}'`,
    isBinaryType: binaryTypes(
      'binary', 'varbinary', 'tinyblob', 'blob', 'mediumblob', 'longblob', 'bit',
      'geometry', 'point', 'linestring', 'polygon', 'multipoint', 'multilinestring', 'multipolygon',
      'geometrycollection', 'geomcollection',
    ),
    hexCell: BACKSLASH_HEX,
    importLiteral: mysqlHexTextLiteral,
    importByteaLiteral: (hex) => `X'${hex}'`,
    storage: {
      signedTinyint: true,
      bareFloatBits: 32,
      floatDigits: 6,
      moneyScale: 4,
      secondDigits: 0,
      coarseDatetime: false,
    },
    foreignKeyActions: FOREIGN_KEY_ACTIONS,
    defaultPresets: MYSQL_PRESETS,
    transaction: SQL_TRANSACTION,
    limitClause: limitOffset,
    caseInsensitiveLike: (column, pattern) =>
      `LOWER(CAST(${column} AS CHAR)) LIKE LOWER(${pattern})`,
    emptyEditorSql: 'SELECT 1;',
    requiresSchemaOnCreate: true,
    currentTimestamp: 'CURRENT_TIMESTAMP',
    scriptSeparator: '\n',
    pagingRequiresOrder: false,
    objects: MYSQL_OBJECTS,
    capabilities: {
      transactionalDdl: false,
      materializedViews: false,
      routineOverloading: false,
      orReplaceRoutines: false,
      partialIndexes: false,
      onlineIndexBuild: true,
      explainPlanTree: false,
      routines: true,
      emptyDatabaseAllowed: true,
      dollarQuotes: false,
      hashComments: true,
      backtickIdents: true,
      ilike: false,
      invalidIndexes: false,
      bracketIdents: false,
      batchSeparator: false,
      identityColumns: false,
      rowSecurity: false,
      platformOverview: false,
      caseInsensitiveNames: true,
    },
  },
  SQLServer: {
    id: 'SQLServer',
    paradigm: 'relational',
    family: 'SQLServer',
    supported: true,
    databaseOptional: false,
    connectionParams: [],
    nouns: RELATIONAL_NOUNS,
    label: 'SQL Server',
    defaultPort: 1433,
    defaultUser: 'sa',
    defaultDatabase: '',
    defaultSchema: 'dbo',
    defaultSsl: false,
    uriSchemes: ['sqlserver', 'mssql'],
    formatterLanguage: 'transactsql',
    editorDialect: 'MSSQL',
    quoteIdent: quoteBracketIdent,
    quoteLiteral: quoteNationalLiteral,
    pathExpressions: sqlServerPaths(quoteBracketIdent, quoteNationalLiteral),
    booleanLiteral: (value) => (value ? '1' : '0'),
    emptyInsert: 'DEFAULT VALUES',
    byteaLiteral: (hex) => `0x${hex}`,
    isBinaryType: binaryTypes('binary', 'varbinary', 'image', 'rowversion', 'timestamp'),
    hexCell: /^(?:\\x|0x)([0-9a-f]*)$/i,
    importLiteral: quoteNationalLiteral,
    importByteaLiteral: (hex) => `0x${hex}`,
    storage: { signedTinyint: false, bareFloatBits: 64, moneyScale: 4, secondDigits: 7, coarseDatetime: true },
    foreignKeyActions: [
      { value: '', label: 'Default' },
      { value: 'NO ACTION', label: 'NO ACTION' },
      { value: 'CASCADE', label: 'CASCADE' },
      { value: 'SET NULL', label: 'SET NULL' },
      { value: 'SET DEFAULT', label: 'SET DEFAULT' },
    ],
    defaultPresets: [
      { label: 'NULL', sql: 'NULL' },
      { label: 'GETDATE()', sql: 'GETDATE()' },
      { label: 'SYSUTCDATETIME()', sql: 'SYSUTCDATETIME()' },
      { label: 'NEWID()', sql: 'NEWID()' },
      { label: 'NEWSEQUENTIALID()', sql: 'NEWSEQUENTIALID()' },
      { label: '0', sql: '0' },
      { label: '1', sql: '1' },
    ],
    // GO ends the batch. CREATE OR ALTER of a module must be the first statement of its batch,
    // and a bare BEGIN would open a T-SQL block instead of a transaction.
    transaction: {
      begin: 'SET XACT_ABORT ON;\nBEGIN TRANSACTION;\nGO',
      commit: 'GO\nCOMMIT TRANSACTION;',
    },
    limitClause: (limit, offset) => `OFFSET ${offset} ROWS FETCH NEXT ${limit} ROWS ONLY`,
    caseInsensitiveLike: (column, pattern) =>
      `LOWER(CAST(${column} AS NVARCHAR(MAX))) LIKE LOWER(${pattern}) ESCAPE '\\'`,
    emptyEditorSql: 'SELECT TOP (50) name FROM sys.tables;',
    requiresSchemaOnCreate: false,
    currentTimestamp: 'SYSUTCDATETIME()',
    scriptSeparator: '\nGO\n',
    pagingRequiresOrder: true,
    insertChunkSize: 1000,
    objects: SQLSERVER_OBJECTS,
    capabilities: {
      transactionalDdl: true,
      materializedViews: false,
      routineOverloading: false,
      orReplaceRoutines: true,
      partialIndexes: true,
      onlineIndexBuild: true,
      explainPlanTree: false,
      routines: true,
      emptyDatabaseAllowed: false,
      dollarQuotes: false,
      hashComments: false,
      backtickIdents: false,
      ilike: false,
      invalidIndexes: false,
      bracketIdents: true,
      batchSeparator: true,
      identityColumns: true,
      rowSecurity: false,
      platformOverview: false,
      caseInsensitiveNames: false,
    },
  },
};

// PostgreSQL stays first: a plain postgres:// string resolves to the first engine with that scheme.
export const DIALECTS: Record<SqlFamily | 'Supabase', DialectMeta> = {
  ...NATIVE_DIALECTS,
  Supabase: supabaseDialect(NATIVE_DIALECTS.PostgreSQL),
};

export const SUPPORTED_DIALECTS: DialectMeta[] = Object.values(DIALECTS).filter((d) => d.supported);

const DIALECT_BY_ID: Partial<Record<DatabaseDialect, DialectMeta>> = DIALECTS;

export function dialectMeta(id: DatabaseDialect): DialectModule | undefined {
  return DIALECT_BY_ID[id];
}

export function dialectModule(id: DatabaseDialect): DialectModule | undefined {
  return dialectMeta(id);
}

export type EngineModule = DialectMeta | DocumentEngineMeta;

export const ENGINES: Record<SqlFamily | 'Supabase' | 'MongoDB', EngineModule> = {
  ...DIALECTS,
  MongoDB: MONGODB,
};

export const SUPPORTED_ENGINES: EngineModule[] = Object.values(ENGINES).filter((e) => e.supported);

const ENGINE_BY_ID: Partial<Record<DatabaseDialect, EngineModule>> = ENGINES;

export function engineMeta(id: DatabaseDialect): EngineModule | undefined {
  return ENGINE_BY_ID[id];
}

export function isDocumentEngine(m: EngineModule | undefined): m is DocumentEngineMeta {
  return m?.paradigm === 'document';
}

export function documentEngine(id: DatabaseDialect): DocumentEngineMeta | undefined {
  const meta = engineMeta(id);
  return isDocumentEngine(meta) ? meta : undefined;
}
