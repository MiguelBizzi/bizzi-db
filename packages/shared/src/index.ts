export type DatabaseDialect =
  | 'PostgreSQL'
  | 'MySQL'
  | 'SQLServer'
  | 'Supabase'
  | 'MongoDB'
  | 'SQLite'
  | 'ClickHouse'
  | 'DuckDB';

export type Environment = 'production' | 'staging' | 'development';

export type ConnectionStatus = 'connected' | 'connecting' | 'disconnected' | 'error';

export type SslMode = 'disabled' | 'require' | 'enabled';

export type SshAuthMethod = 'password' | 'privateKey';

export interface AppSettings {
  keychainEnabled: boolean;
  warnDestructive: boolean;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  keychainEnabled: false,
  warnDestructive: true,
};

export interface SystemFont {
  family: string;
  monospaced: boolean;
}

export interface ColumnDefinition {
  name: string;
  type: string;
  isPrimary?: boolean;
  isNullable?: boolean;
  isUnique?: boolean;
  defaultValue?: string | null;
  comment?: string;
  enumValues?: string[];
  foreignKey?: {
    targetTable: string;
    targetColumn: string;
    targetSchema?: string;
    onDelete?: string;
    onUpdate?: string;
    /** Constraint name, needed to drop the key. */
    name?: string;
    /** Set when the constraint has more than one column, so this column alone cannot redefine it. */
    composite?: boolean;
  };
  /** Generation expression. Present only for a generated column. */
  generated?: string;
  /** `ON UPDATE` expression, such as `CURRENT_TIMESTAMP(6)`. */
  onUpdate?: string;
  /** SQL Server `IDENTITY(seed, increment)`. */
  identity?: { seed: number; increment: number };
  /** Name of the default constraint, when the engine reports one. */
  defaultConstraint?: string;
  /** A computed column stored on disk. */
  persisted?: boolean;
  collation?: string;
}

export interface IndexKey {
  expression: string;
  isExpression: boolean;
  descending: boolean;
  nullsFirst?: boolean;
  opclass?: string;
  collation?: string;
}

export type IndexConstraintKind = 'primary' | 'unique' | 'exclusion';

export interface IndexStorageParam {
  name: string;
  value: string;
}

export interface IndexDefinition {
  name: string;
  columns: string[];
  isUnique: boolean;
  type: string;
  keys?: IndexKey[];
  includeColumns?: string[];
  predicate?: string;
  definition?: string;
  isPrimary?: boolean;
  constraint?: { name: string; kind: IndexConstraintKind };
  isValid?: boolean;
  nullsNotDistinct?: boolean;
  storageParams?: IndexStorageParam[];
  tablespace?: string;
  sizeBytes?: number;
  scans?: number;
}

export type RoutineKind = 'function' | 'procedure';

export type ParameterMode = 'in' | 'out' | 'inout' | 'variadic' | 'table';

export interface RoutineParameter {
  name: string;
  dataType: string;
  mode: ParameterMode;
  default?: string;
}

export interface RoutineDefinition {
  id: string;
  oid: string;
  schema: string;
  name: string;
  kind: RoutineKind;
  identityArguments: string;
  parameters: RoutineParameter[];
  returnType?: string;
  returnsSet: boolean;
  language: string;
  volatility: 'immutable' | 'stable' | 'volatile';
  isStrict: boolean;
  securityDefiner: boolean;
  parallel?: 'safe' | 'restricted' | 'unsafe';
  leakproof?: boolean;
  cost?: number;
  rows?: number;
  hasSqlBody: boolean;
  comment?: string;
  owner?: string;
  /** MySQL data-access characteristic (`READS SQL DATA`, …). */
  dataAccess?: string;
  /** SQL Server `EXECUTE AS` (`CALLER`, `SELF`, `OWNER`, or a user). */
  executeAs?: string;
  /** The platform owns the structure. */
  managed?: boolean;
}

export interface RoutineSource {
  definition: string;
  body: string;
}

export interface RoutineSourceRequest {
  connectionId: string;
  schema: string;
  oid: string;
}

export interface TableSchema {
  id: string;
  name: string;
  schema: string;
  description?: string;
  rowCount: number;
  sizeMb: number;
  tags: string[];
  columns: ColumnDefinition[];
  indexes: IndexDefinition[];
  createdAt: string;
  updatedAt: string;
  isView?: boolean;
  viewSql?: string;
  isMaterialized?: boolean;
  /** MySQL `SQL SECURITY` (`DEFINER` or `INVOKER`). */
  sqlSecurity?: string;
  /** The platform owns the structure. */
  managed?: boolean;
  rowsReadOnly?: boolean;
  /** Absent when unknown or when the engine has no row level security. */
  rowSecurity?: boolean;
  policies?: PolicyDefinition[];
  /**
   * What the view's `WITH (...)` clause sets. Absent when unknown or when the engine does not
   * report it; empty when the view sets none.
   */
  viewOptions?: ViewOption[];
}

export interface ViewOption {
  name: string;
  value: string;
}

export interface PolicyDefinition {
  name: string;
  command: 'ALL' | 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE';
  permissive: boolean;
  roles: string[];
  usingExpr?: string;
  checkExpr?: string;
}

/** Read apart, so that slow `details` never hold back the `essentials`. */
export type PlatformGroup = 'essentials' | 'details';

export interface PlatformOverview {
  sections: PlatformSection[];
}

export interface PlatformSection {
  id: string;
  /** Set when the section could not be read; `metrics` and `items` are then empty. */
  error?: string;
  metrics: PlatformMetric[];
  items: PlatformItem[];
}

export interface PlatformMetric {
  key: string;
  value: number;
}

export interface PlatformItem {
  kind: string;
  schema?: string;
  name: string;
  details: Record<string, string>;
}

export interface DatabaseSchema {
  id: string;
  name: string;
  dialect: DatabaseDialect;
  version: string;
  connectionHost: string;
  connectionPort: number;
  environment: Environment;
  status: ConnectionStatus;
  tables: TableSchema[];
  routines?: RoutineDefinition[];
  languages?: string[];
  serverVersionNum?: number;
  totalSizeMb: number;
  activeConnections: number;
  queriesPerSecond: number;
  paradigm?: Paradigm;
  collections?: CollectionSchema[];
}

export type TabType =
  | 'table_data'
  | 'sql_editor'
  | 'erd_schema'
  | 'metrics'
  | 'activity_log'
  | 'schema_designer'
  | 'platform_overview'
  | 'function_designer'
  | 'view_designer'
  | 'collection_documents'
  | 'document_query';

export interface WorkspaceTab {
  id: string;
  type: TabType;
  title: string;
  databaseId?: string;
  tableId?: string;
  tableName?: string;
  /** A `function_designer` tab's routine; absent while creating one. (A
   *  `view_designer` tab uses `tableId`, absent while creating.) */
  routineId?: string;
  sqlContent?: string;
  sqlQuery?: string;
  isPinned?: boolean;
  hasUncommittedChanges?: boolean;
  isQueryRunning?: boolean;
}

export interface PendingCellUpdate {
  rowId: string | number;
  primaryKeyValue: unknown;
  columnName: string;
  oldValue: unknown;
  newValue: unknown;
}

export interface PendingRowInsert {
  tempId: string;
  data: Record<string, unknown>;
}

export interface PendingRowDelete {
  rowId: string | number;
  primaryKeyValue: unknown;
  rowData: Record<string, unknown>;
}

export type ImportPayload =
  | { kind: 'sql'; statements: string[]; identityInsert: boolean }
  /** `idPrefix` is an ObjectId without its counter, for the documents that have no `_id`. */
  | { kind: 'documents'; documents: string[]; idPrefix?: string };

/** `null` is NULL; `default` is the DEFAULT keyword, not a text that reads like it. */
export type ImportSampleValue = string | null | { default: true };

/** A checked file waiting in Pending Changes. `payload` holds every row; `sample` only the first ones. */
export interface PendingImport {
  id: string;
  fileName: string;
  rowCount: number;
  columns: string[];
  sample: Record<string, ImportSampleValue>[];
  payload: ImportPayload;
}

export interface PendingModifications {
  updates: PendingCellUpdate[];
  inserts: PendingRowInsert[];
  deletes: PendingRowDelete[];
  tableAction?: 'truncate' | 'drop' | null;
  /**
   * Collections only: each edited document as it was when its first edit was
   * staged, keyed by `_id` text. Apply sends it as the replace guard, so it is
   * never refreshed while the edit is staged.
   */
  documentOriginals?: Record<string, DocValue>;
  imports?: PendingImport[];
}

export interface FilterClause {
  id: string;
  column: string;
  operator:
    | '='
    | '!='
    | '>'
    | '<'
    | '>='
    | '<='
    | 'LIKE'
    | 'ILIKE'
    | 'IS NULL'
    | 'IS NOT NULL'
    | 'IN';
  value: string;
  enabled: boolean;
}

export interface SortClause {
  column: string;
  direction: 'ASC' | 'DESC';
}

export interface ExplainPlanNode {
  nodeType: string;
  relationName?: string;
  alias?: string;
  startupCost: number;
  totalCost: number;
  planRows: number;
  planWidth: number;
  actualStartupTimeMs?: number;
  actualTotalTimeMs?: number;
  actualRows?: number;
  filter?: string;
  indexName?: string;
  indexCond?: string;
  children?: ExplainPlanNode[];
}

export type QueryErrorCategory =
  | 'syntax'
  | 'reference'
  | 'constraint'
  | 'permission'
  | 'connection'
  | 'timeout'
  | 'other';

/** 1-based, counted in characters, relative to the statement that failed. */
export interface QueryErrorPosition {
  offset: number;
  line: number;
  /** Absent when the engine reports a line but not a column. */
  column?: number;
}

/** A query failure as the database reported it. */
export interface QueryErrorInfo {
  category: QueryErrorCategory;
  severity?: string;
  /** SQLSTATE, when the engine has one. TDS errors leave this empty. */
  code?: string;
  /** Vendor error number when the engine has one besides the SQLSTATE (MySQL errno). */
  vendorCode?: number;
  message: string;
  detail?: string;
  hint?: string;
  position?: QueryErrorPosition;
  schema?: string;
  table?: string;
  column?: string;
  constraint?: string;
}

export interface QueryExecutionResult {
  id: string;
  query: string;
  timestamp: string;
  executionTimeMs: number;
  affectedRows?: number;
  /**
   * Rows an UPDATE found, changed or not. Only MySQL reports it, because its
   * `affectedRows` leaves out rows that already hold the new value.
   */
  matchedRows?: number;
  columns?: string[];
  /** The key of each of `columns` in `rows`. Set only when a name repeats; otherwise the names are the keys. */
  columnKeys?: string[];
  /** The keys in `rows` of the binary columns, whose cells are hex. Text can look the same. */
  binaryColumns?: string[];
  rows?: Record<string, unknown>[];
  error?: string;
  /** Structured form of `error`, when the database reported it. */
  errorInfo?: QueryErrorInfo;
  /** Set when `rows` is one page of a larger result (see `ExecuteQueryRequest.pageSize`). */
  pageSize?: number;
  pageOffset?: number;
  /** Rows the whole query returns; only known when the page was counted. */
  totalRows?: number;
  explainPlan?: ExplainPlanNode;
}

export interface QueryExecuteResponse {
  results: QueryExecutionResult[];
}

export interface SavedQuery {
  id: string;
  title: string;
  description?: string;
  sql: string;
  databaseId: string;
  tags: string[];
  createdAt: string;
  isBookmarked: boolean;
}

export interface ActivityLogItem {
  id: string;
  timestamp: string;
  databaseName: string;
  query: string;
  type: 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE' | 'DDL' | 'EXPLAIN' | 'SYSTEM';
  executionTimeMs: number;
  rowsAffected: number;
  status: 'SUCCESS' | 'ERROR';
  errorMessage?: string;
  user: string;
}

export interface ConnectionFolder {
  id: string;
  name: string;
}

export interface SaveFolderInput {
  id?: string;
  name: string;
}

export interface ConnectionProfile {
  id: string;
  name: string;
  dialect: DatabaseDialect;
  host: string;
  port: number;
  database: string;
  user: string;
  sslMode: SslMode;
  poolSize: number;
  environment: Environment;
  status: ConnectionStatus;
  folderId?: string | null;
  sortOrder?: number;
  sshEnabled: boolean;
  sshHost: string;
  sshPort: number;
  sshUser: string;
  sshAuth: SshAuthMethod;
  sshKeyPath?: string | null;
  params?: Record<string, string>;
}

export interface SaveConnectionInput {
  id?: string;
  name: string;
  dialect: DatabaseDialect;
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  sslMode: SslMode;
  poolSize: number;
  environment: Environment;
  folderId?: string | null;
  sshEnabled: boolean;
  sshHost: string;
  sshPort: number;
  sshUser: string;
  sshAuth: SshAuthMethod;
  sshKeyPath?: string | null;
  sshPassword: string;
  sshPassphrase: string;
  params?: Record<string, string>;
}

export interface TestConnectionResult {
  ok: boolean;
  latencyMs: number;
  message: string;
}

export interface SshHostKeyInfo {
  algorithm: string;
  /** `SHA256:` and unpadded base64, the way `ssh` prints it. */
  fingerprint: string;
}

/** An SSH server showed a key that is not trusted yet, so nothing was sent to it. */
export interface SshHostKeyQuestion {
  host: string;
  port: number;
  offered: SshHostKeyInfo;
  /** The key trusted until now. `null` the first time the server is seen. */
  trusted: SshHostKeyInfo | null;
}

export interface TablePreviewRequest {
  connectionId: string;
  schema: string;
  table: string;
  limit: number;
  offset: number;
  /** Conditions the database applies; only matching rows are returned and counted. */
  filters?: Pick<FilterClause, 'column' | 'operator' | 'value'>[];
}

export interface ExecuteQueryRequest {
  connectionId: string;
  sql: string;
  recordHistory?: boolean;
  /** Pages single read-only statements; omitted, every row is returned. */
  pageSize?: number;
  /** Cuts the statement and error text in the response and in history to this many characters. */
  echoLimit?: number;
}

export interface QueryPageRequest {
  connectionId: string;
  sql: string;
  limit: number;
  offset: number;
  /** Also count the rows the query returns in all (one extra scan). */
  withCount?: boolean;
}

/** Half-open statement range in a script, in UTF-16 units (editor offsets). */
export interface SqlRange {
  start: number;
  end: number;
}

export type RiskKind = 'updateAll' | 'deleteAll' | 'truncate' | 'drop' | 'destructiveAlter';

/** A statement that destroys data or objects. */
export interface StatementRisk {
  kind: RiskKind;
  sql: string;
  /** Unquoted name of what a `drop` removes, when it can be read. */
  object?: string | null;
}

export interface SchemaSyncRequest {
  connectionId: string;
  lastFingerprint?: string | null;
  force?: boolean;
}

export interface SchemaSyncResponse {
  fingerprint: string;
  schema: DatabaseSchema | null;
}

export interface WorkspaceState {
  tabs: WorkspaceTab[];
  activeTabId: string | null;
  currentConnectionId: string | null;
  /** Last active tab of each connection, so switching back restores it. */
  activeTabByConnection?: Record<string, string>;
}

export const DEFAULT_PREVIEW_LIMIT = 100;

export type Paradigm = 'relational' | 'document';

/** Numbers are strings so JavaScript never rounds them; object entries are
 *  pairs so key order survives. */
export type DocValue =
  | { t: 'null' }
  | { t: 'bool'; v: boolean }
  | { t: 'int32'; v: string }
  | { t: 'int64'; v: string }
  | { t: 'double'; v: string }
  | { t: 'decimal128'; v: string }
  | { t: 'string'; v: string }
  | { t: 'objectId'; v: string }
  /** ISO-8601 UTC, millisecond precision, `Z` suffix. */
  | { t: 'date'; v: string }
  | { t: 'binary'; subtype: number; base64: string }
  | { t: 'timestamp'; seconds: number; increment: number }
  | { t: 'regex'; pattern: string; options: string }
  | { t: 'object'; entries: [string, DocValue][] }
  | { t: 'array'; items: DocValue[] }
  | { t: 'minKey' }
  | { t: 'maxKey' }
  | { t: 'undefined' }
  /** Code, symbol and DBPointer, as canonical EJSON text. */
  | { t: 'other'; ejson: string };

export interface Namespace {
  database: string;
  collection: string;
}

export type CollectionKind = 'collection' | 'view' | 'timeseries';

export interface DocumentIndex {
  name: string;
  /** Field and direction or type: `"1"`, `"-1"`, `"text"`, `"2dsphere"`, `"hashed"`. */
  keys: [string, string][];
  unique: boolean;
  sparse: boolean;
  hidden: boolean;
  ttlSeconds?: number | null;
  partialFilter?: string | null;
}

export interface CollectionSchema {
  /** `"<db>.<coll>"`. */
  id: string;
  database: string;
  name: string;
  kind: CollectionKind;
  viewOn?: string | null;
  capped: boolean;
  documentCount?: number | null;
  sizeMb?: number | null;
  indexes: DocumentIndex[];
  validator?: CollectionValidator | null;
}

export interface CollectionValidator {
  /** `jsonSchema`: `schema` is the `$jsonSchema` document. `query`: it is the whole validator. */
  kind: 'jsonSchema' | 'query';
  schema: string;
  level: 'off' | 'moderate' | 'strict';
  action: 'warn' | 'error';
}

export type DocumentOp =
  | { kind: 'replace'; original: string; replacement: string }
  | { kind: 'delete'; ids: string[] }
  | { kind: 'deleteAll' }
  | { kind: 'drop' }
  /** Document i gets the ObjectId `firstId` + i when it has no `_id`; without `firstId` the driver picks one. */
  | { kind: 'insertMany'; documents: string[]; firstId?: string };

export interface DocumentOpResult {
  ok: boolean;
  /** For a failed `insertMany`, the documents inserted before the failure; absent when that is not known. */
  affected?: number | null;
  error?: string | null;
}

/** Why a text cannot be inserted as a document. `line` is 1-based, within the document's own text. */
export interface DocumentProblem {
  message: string;
  line?: number;
}

export interface IndexDraft {
  name?: string | null;
  keys: [string, string][];
  unique: boolean;
  sparse: boolean;
  hidden: boolean;
  ttlSeconds?: number | null;
  /** Empty means no partial filter. */
  partialFilter: string;
}

/** `filter`, `projection` and `sort` are shell-syntax documents; empty means `{}`. */
export interface FindRequest {
  connectionId: string;
  ns: Namespace;
  filter: string;
  projection: string;
  sort: string;
  limit: number;
  skip: number;
  filters?: FilterClause[];
  /** Field path to the BSON type aliases seen for it. */
  filterTypes?: Record<string, string[]>;
}

export interface DocumentPage {
  documents: DocValue[];
  /** Absent when the count did not finish in time. */
  total?: number | null;
  executionTimeMs: number;
  error?: string | null;
  errorInfo?: QueryErrorInfo | null;
}

export interface DocumentCommandResult {
  id: string;
  command: string;
  timestamp: string;
  executionTimeMs: number;
  documents?: DocValue[] | null;
  value?: DocValue | null;
  affected?: number | null;
  error?: string | null;
  errorInfo?: QueryErrorInfo | null;
}

export interface FieldSummary {
  path: string;
  /** BSON type name and how many sampled documents had it. */
  types: [string, number][];
  presentIn: number;
}

export interface FieldSample {
  sampled: number;
  fields: FieldSummary[];
}

export type DocumentExportFormat = 'jsonArray' | 'ndjson' | 'csv';

export type ExtJsonMode = 'relaxed' | 'canonical';

export interface DocumentExportRequest {
  connectionId: string;
  ns: Namespace;
  filter: string;
  projection: string;
  sort: string;
  format: DocumentExportFormat;
  mode: ExtJsonMode;
  fileName: string;
  /** When non-empty they replace `filter`, as in `FindRequest`. */
  filters?: FilterClause[];
  filterTypes?: Record<string, string[]>;
}

export type ImportFormat = 'csv' | 'json';

export type ImportEncoding = 'utf-8' | 'utf-16le' | 'utf-16be' | 'windows-1252';

export interface ImportFileInfo {
  id: string;
  name: string;
  sizeBytes: number;
}

/** `null` means detect from the file. */
export interface ImportOptions {
  format: ImportFormat | null;
  encoding: ImportEncoding | null;
  delimiter: string | null;
  hasHeader: boolean;
}

export interface ImportSummary {
  format: ImportFormat;
  encoding: ImportEncoding;
  delimiter: string | null;
  columns: string[];
  rowCount: number;
  replacedCharacters: boolean;
}

export type ImportErrorCode =
  | 'empty'
  | 'tooLarge'
  | 'tooManyRows'
  | 'tooManyColumns'
  | 'unreadable'
  | 'unclosedQuote'
  | 'syntax'
  | 'notObject';

export interface ImportParseResult {
  summary?: ImportSummary;
  error?: { code: ImportErrorCode; line?: number };
}

/** `missing` means the record has no value for that column, unlike `null`. */
export type ImportCell =
  | null
  | boolean
  | string
  | { number: string }
  | { json: string }
  | { missing: true };

export interface ImportRow {
  line: number;
  cells: ImportCell[];
  /** The record's own text, for JSON files. */
  raw?: string;
  extraCells: boolean;
  /** Text follows a closing quote. Absent when there is none. */
  strayQuote?: boolean;
}

/** `x` and `y` are CSS pixels. Only a `drop` has a `file` (the first one) and a `fileCount`. */
export interface ImportDragEvent {
  phase: 'enter' | 'over' | 'leave' | 'drop';
  x: number;
  y: number;
  file?: ImportFileInfo;
  /** Known on `enter` and `drop`; 0 when text is dragged. */
  fileCount: number;
}
