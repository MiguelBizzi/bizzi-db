import type {
  DatabaseDialect,
  IndexDefinition,
  ParameterMode,
  RoutineDefinition,
  RoutineKind,
  TableSchema,
} from '../../types';
import { moduleFor, wrapTransaction } from '../dialectQuote';
import type { TableRef } from '../schemaChange';
import type { T } from '../../i18n';

export interface IndexKeyDraft {
  kind: 'column' | 'expression';
  /** Column name, or expression source (without wrapping parentheses). */
  value: string;
  descending: boolean;
  nulls: 'default' | 'first' | 'last';
  /** Raw operator class; empty for the type's default. */
  opclass: string;
  /** Raw collation; empty for the default. */
  collation: string;
}

export function emptyKeyDraft(column = ''): IndexKeyDraft {
  return { kind: 'column', value: column, descending: false, nulls: 'default', opclass: '', collation: '' };
}

export interface IndexDraft {
  name: string;
  /** Access method id, lower case. */
  method: string;
  unique: boolean;
  keys: IndexKeyDraft[];
  include: string[];
  /** Partial-index condition without `WHERE`; empty for a full index. */
  predicate: string;
  nullsNotDistinct: boolean;
  storageParams: { name: string; value: string }[];
  /** Empty for the database default. */
  tablespace: string;
  /** Build without blocking writes (not inside a transaction). */
  concurrently: boolean;
  ifNotExists: boolean;
  /** MySQL `INVISIBLE`. */
  invisible?: boolean;
  comment?: string;
}

export interface RoutineParameterDraft {
  mode: Exclude<ParameterMode, 'table'>;
  name: string;
  dataType: string;
  /** Default expression; empty for none. */
  default: string;
}

export function emptyParameterDraft(): RoutineParameterDraft {
  return { mode: 'in', name: '', dataType: '', default: '' };
}

export type ReturnDraft =
  | { kind: 'type'; type: string; setOf: boolean }
  | { kind: 'table'; columns: { name: string; dataType: string }[] };

export interface RoutineDraft {
  schema: string;
  name: string;
  kind: RoutineKind;
  /** Arguments; `RETURNS TABLE` columns live in `returns`. */
  parameters: RoutineParameterDraft[];
  /** Ignored for procedures. */
  returns: ReturnDraft;
  language: string;
  body: string;
  volatility: 'immutable' | 'stable' | 'volatile';
  strict: boolean;
  securityDefiner: boolean;
  /** Empty when the dialect has none. */
  parallel: '' | 'safe' | 'restricted' | 'unsafe';
  leakproof: boolean;
  /** Planner estimates; empty for the default. */
  cost: string;
  rows: string;
  comment: string;
  /** MySQL data-access characteristic. Omitted for Postgres. */
  dataAccess?: 'CONTAINS SQL' | 'NO SQL' | 'READS SQL DATA' | 'MODIFIES SQL DATA';
}

export interface ViewDraft {
  schema: string;
  name: string;
  /** Fixed once the view exists. */
  materialized: boolean;
  /** The SELECT. */
  definition: string;
  comment: string;
  /** Materialized views: populate on creation (otherwise WITH NO DATA). */
  withData: boolean;
  /** Plain views: drop and recreate instead of CREATE OR REPLACE. */
  recreate: boolean;
  /** MySQL `WITH CHECK OPTION`. */
  checkOption?: boolean;
  /** MySQL `SQL SECURITY`. Omitted means DEFINER, the server default. */
  sqlSecurity?: 'DEFINER' | 'INVOKER';
  /** New PostgreSQL views: run as the caller, so row level security applies. Absent when not offered. */
  securityInvoker?: boolean;
}

/**
 * What applying a change will run. `transactional` scripts are wrapped in one
 * transaction; others run statement by statement (e.g. CONCURRENTLY builds).
 */
export interface DdlPlan {
  ok: true;
  mode: 'none' | 'create' | 'alter' | 'replace' | 'recreate' | 'drop';
  statements: string[];
  transactional: boolean;
  warnings: string[];
}

/** The change can't be made this way; `reason` says why and what to do instead. */
export interface DdlRefusal {
  ok: false;
  reason: string;
}

export type DdlResult = DdlPlan | DdlRefusal;

export interface IndexContext {
  table: TableSchema;
  /** Every table of the database, for name collisions within the schema. */
  tables: TableSchema[];
  serverVersionNum?: number;
}

/** Index and routine DDL for one dialect. Every function is pure. */
export interface ObjectDdl {
  emptyIndexDraft(table: TableSchema): IndexDraft;
  indexDraftFrom(index: IndexDefinition): IndexDraft;
  suggestIndexName(draft: IndexDraft, ctx: IndexContext): string;
  validateIndex(draft: IndexDraft, ctx: IndexContext, original?: IndexDefinition, t?: T): string[];
  createIndex(draft: IndexDraft, ctx: IndexContext, t?: T): DdlResult;
  planIndexChange(original: IndexDefinition, draft: IndexDraft, ctx: IndexContext, t?: T): DdlResult;
  dropIndex(
    index: IndexDefinition,
    table: TableSchema,
    opts: { concurrently: boolean },
    t?: T
  ): DdlResult;

  emptyRoutineDraft(schema: string, kind: RoutineKind): RoutineDraft;
  routineDraftFrom(routine: RoutineDefinition, body: string): RoutineDraft;
  validateRoutine(draft: RoutineDraft, t?: T): string[];
  createRoutine(draft: RoutineDraft, t?: T): DdlResult;
  planRoutineChange(
    original: RoutineDefinition,
    body: string,
    draft: RoutineDraft,
    t?: T
  ): DdlResult;
  dropRoutine(routine: RoutineDefinition, t?: T): DdlResult;

  emptyViewDraft(schema: string, serverVersionNum?: number): ViewDraft;
  viewDraftFrom(view: TableSchema): ViewDraft;
  validateView(draft: ViewDraft, t?: T): string[];
  createView(draft: ViewDraft, t?: T): DdlResult;
  copyView(view: TableSchema, t?: T): DdlResult;
  planViewChange(view: TableSchema, draft: ViewDraft, t?: T): DdlResult;
  dropView(view: TableSchema, t?: T): DdlResult;
}

export interface AccessDdl {
  setRowSecurity(table: TableRef, enabled: boolean): string;
  dropPolicy(table: TableRef, policy: string): string;
  policyTemplate(table: TableRef): string;
  setPublished(publication: string, table: TableRef, published: boolean): string;
}

export interface BanLength {
  amount: number;
  unit: 'hour' | 'day';
}

/** A setting left out is not written. */
export interface BucketSettings {
  isPublic?: boolean;
  /** Bytes; `null` is no limit. */
  sizeLimit?: number | null;
  /** `null` is any type. */
  mimeTypes?: string[] | null;
}

export interface RoutineRef extends TableRef {
  /** As the server shows them, which leaves out the schemas in the `search_path` of the time. */
  arguments: string;
  /** The types of the input arguments with their schemas, which name the same function anywhere. */
  inputTypes: string;
  /** Every argument's mode and type. A procedure can differ from another only in an OUT argument. */
  argumentTypes: string;
  isProcedure: boolean;
}

/** Changes to a hosted platform's own objects. */
export interface PlatformDdl {
  confirmEmail(userId: string): string;
  banUser(userId: string, length: BanLength | null): string;
  unbanUser(userId: string): string;
  signOutUser(userId: string): string;
  deleteUser(userId: string): string;
  createBucket(name: string, settings: BucketSettings): string;
  updateBucket(id: string, changes: BucketSettings): string;
  setSecurityInvoker(view: TableRef): string;
  revokeApiAccess(table: TableRef): string;
  emptySearchPath(routine: RoutineRef): string;
  revokeExecute(routine: RoutineRef): string;
  createExtension(name: string, schema?: string): string;
  dropExtension(name: string): string;
  updateExtension(name: string, version: string): string;
  setStatementTimeout(role: string, ms: number | null): string;
  setJobActive(jobId: string, active: boolean): string;
  cancelQuery(pid: number, startedAt: string): string;
}

export function planScript(plan: DdlPlan, dialect: DatabaseDialect): string {
  if (plan.statements.length === 0) return '';
  const body = plan.statements.join(moduleFor(dialect).scriptSeparator);
  return plan.transactional && plan.statements.length > 1 ? wrapTransaction(dialect, body) : body;
}
