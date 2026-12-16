import { DIALECTS } from '@db/database';
import { tEn, type T } from '../../../i18n';
import type { IndexDefinition, TableSchema } from '../../../types';
import { qualifyTable as qualifyQuoted } from '../../schemaChange';
import {
  emptyKeyDraft,
  type DdlResult,
  type IndexContext,
  type IndexDraft,
  type IndexKeyDraft,
} from '../types';

const { quoteIdent, quoteLiteral } = DIALECTS.SQLServer;
const qualify = (schema: string, name: string) => qualifyQuoted(schema, name, quoteIdent);
const caps = DIALECTS.SQLServer.objects.indexes;

export function emptyIndexDraft(_table: TableSchema): IndexDraft {
  return {
    name: '',
    method: caps.defaultMethod,
    unique: false,
    keys: [],
    include: [],
    predicate: '',
    nullsNotDistinct: false,
    storageParams: [],
    tablespace: '',
    concurrently: false,
    ifNotExists: false,
    invisible: false,
    comment: '',
  };
}

export function indexDraftFrom(index: IndexDefinition): IndexDraft {
  const keys: IndexKeyDraft[] = index.keys?.length
    ? index.keys.map((key) => ({
        ...emptyKeyDraft(key.expression),
        kind: key.isExpression ? 'expression' : 'column',
        descending: key.descending,
      }))
    : index.columns.map((column) => emptyKeyDraft(column));
  return {
    ...emptyIndexDraft({} as TableSchema),
    name: index.name,
    method: index.type.toLowerCase() || caps.defaultMethod,
    unique: index.isUnique,
    keys,
    include: index.includeColumns ?? [],
    predicate: index.predicate ?? '',
    storageParams: (index.storageParams ?? []).map((param) => ({ name: param.name, value: param.value })),
  };
}

export function suggestIndexName(draft: IndexDraft, ctx: IndexContext): string {
  const cols = draft.keys.map((key) => key.value.replace(/[^\w]+/g, '_')).filter(Boolean);
  return `${ctx.table.name}_${cols.join('_') || 'idx'}`.slice(0, caps.maxNameBytes);
}

export function validateIndex(
  draft: IndexDraft,
  _ctx: IndexContext,
  _original?: IndexDefinition,
  t: T = tEn
): string[] {
  const errors: string[] = [];
  const name = draft.name.trim();
  if (!name) errors.push(t('schema.ddl.nameRequired'));
  else if (new TextEncoder().encode(name).length > caps.maxNameBytes) {
    errors.push(t('schema.ddl.nameTooLong', { max: String(caps.maxNameBytes) }));
  }
  const method = draft.method.toLowerCase();
  const columnstore = method.includes('columnstore');
  if (!columnstore && draft.keys.length === 0) errors.push(t('lib.document.indexDraft.addKey'));
  if (draft.keys.some((key) => !key.value.trim())) errors.push(t('schema.ddl.index.keyNeedsColumn'));
  if (draft.keys.some((key) => key.kind === 'expression')) {
    errors.push(t('schema.ddl.index.sqlServerOnColumns'));
  }
  if (columnstore && draft.unique) errors.push(t('schema.ddl.index.columnstoreUnique'));
  return errors;
}

function keySql(key: IndexKeyDraft): string {
  const column = quoteIdent(key.value.trim());
  return key.descending ? `${column} DESC` : column;
}

function withOptions(draft: IndexDraft): string {
  const parts: string[] = [];
  for (const param of draft.storageParams) {
    const value = param.value.trim();
    if (!value) continue;
    const name = param.name.toUpperCase();
    if (param.name === 'pad_index' || param.name === 'ignore_dup_key') {
      const on = value === '1' || value.toLowerCase() === 'on' || value.toLowerCase() === 'true';
      parts.push(`${name} = ${on ? 'ON' : 'OFF'}`);
    } else if (param.name === 'data_compression') {
      parts.push(`DATA_COMPRESSION = ${value.toUpperCase()}`);
    } else {
      parts.push(`${name} = ${value}`);
    }
  }
  if (draft.concurrently && !draft.method.toLowerCase().includes('columnstore')) {
    parts.push('ONLINE = ON');
  }
  return parts.length > 0 ? ` WITH (${parts.join(', ')})` : '';
}

export function buildCreateIndexSql(table: TableSchema, draft: IndexDraft): string {
  const method = draft.method.toLowerCase();
  const columnstore = method.includes('columnstore');
  const unique = draft.unique && !columnstore ? 'UNIQUE ' : '';
  const head = `CREATE ${unique}${method.toUpperCase()} INDEX ${quoteIdent(draft.name.trim())} ON ${qualify(table.schema, table.name)}`;
  if (columnstore && draft.keys.length === 0) return `${head};`;
  const keys = draft.keys.map(keySql).join(', ');
  const include = draft.include.filter((name) => name.trim()).length
    ? ` INCLUDE (${draft.include.filter((name) => name.trim()).map((name) => quoteIdent(name.trim())).join(', ')})`
    : '';
  const where = draft.predicate.trim() ? ` WHERE ${draft.predicate.trim()}` : '';
  return `${head} (${keys})${include}${where}${withOptions(draft)};`;
}

export function planCreateIndex(table: TableSchema, draft: IndexDraft, t: T = tEn): DdlResult {
  return createIndex(draft, { table, tables: [table] }, t);
}

export function createIndex(draft: IndexDraft, ctx: IndexContext, t: T = tEn): DdlResult {
  const errors = validateIndex(draft, ctx, undefined, t);
  if (errors.length > 0) return { ok: false, reason: errors[0] };
  return {
    ok: true,
    mode: 'create',
    statements: [buildCreateIndexSql(ctx.table, draft)],
    transactional: !draft.concurrently,
    warnings: draft.concurrently ? [t('schema.ddl.index.sqlServerOnline')] : [],
  };
}

export function planIndexChange(
  original: IndexDefinition,
  draft: IndexDraft,
  ctx: IndexContext,
  t: T = tEn
): DdlResult {
  const errors = validateIndex(draft, ctx, original, t);
  if (errors.length > 0) return { ok: false, reason: errors[0] };
  const statements: string[] = [];
  const renamed = draft.name.trim() !== original.name;
  const before = indexDraftFrom(original);
  const sameShape =
    before.method === draft.method.toLowerCase() &&
    before.unique === draft.unique &&
    before.predicate === draft.predicate &&
    before.keys.length === draft.keys.length &&
    before.keys.every((key, i) => key.value === draft.keys[i].value && key.descending === draft.keys[i].descending) &&
    sameStrings(before.include, draft.include) &&
    sameParams(before.storageParams, draft.storageParams);
  if (!sameShape) {
    // Drop the name that exists. Renaming first would make this DROP miss.
    statements.push(dropSql(original, ctx.table));
    statements.push(buildCreateIndexSql(ctx.table, { ...draft, concurrently: false }));
  } else if (renamed) {
    const old = `${quoteIdent(ctx.table.schema)}.${quoteIdent(ctx.table.name)}.${quoteIdent(original.name)}`;
    statements.push(`EXEC sp_rename ${quoteLiteral(old)}, ${quoteLiteral(draft.name.trim())}, N'INDEX';`);
  }
  if (statements.length === 0) {
    return { ok: true, mode: 'none', statements: [], transactional: true, warnings: [] };
  }
  return {
    ok: true,
    mode: sameShape ? 'alter' : 'recreate',
    statements,
    transactional: !draft.concurrently,
    warnings: draft.concurrently ? [t('schema.ddl.index.sqlServerOnline')] : [],
  };
}

function sameStrings(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((value, i) => value === right[i]);
}

function sameParams(
  left: { name: string; value: string }[],
  right: { name: string; value: string }[],
): boolean {
  const norm = (params: { name: string; value: string }[]) =>
    params.map((param) => `${param.name}=${param.value}`).sort();
  const a = norm(left);
  const b = norm(right);
  return a.length === b.length && a.every((value, i) => value === b[i]);
}

function dropSql(index: IndexDefinition, table: TableSchema): string {
  const qualified = qualify(table.schema, table.name);
  if (index.isPrimary || index.constraint) {
    return `ALTER TABLE ${qualified} DROP CONSTRAINT ${quoteIdent(index.constraint?.name || index.name)};`;
  }
  return `DROP INDEX ${quoteIdent(index.name)} ON ${qualified};`;
}

export function dropIndex(
  index: IndexDefinition,
  table: TableSchema,
  opts: { concurrently: boolean },
  t: T = tEn
): DdlResult {
  return {
    ok: true,
    mode: 'drop',
    statements: [dropSql(index, table)],
    transactional: !opts.concurrently,
    warnings: opts.concurrently ? [t('schema.ddl.index.sqlServerOnline')] : [],
  };
}
