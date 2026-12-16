import {
  DIALECTS,
  indexMethod,
  methodSupportsInclude,
  storageParamsFor,
  versionAtLeast,
  type StorageParamSpec,
} from '@db/database';
import { tEn, type T } from '../../../i18n';
import type { IndexDefinition, TableSchema } from '../../../types';
import { qualifyTable as qualifyQuoted } from '../../schemaChange';
import { emptyKeyDraft, type DdlPlan, type DdlResult, type IndexContext, type IndexDraft, type IndexKeyDraft } from '../types';

const { quoteIdent } = DIALECTS.PostgreSQL;
const qualifyTable = (schema: string, name: string) => qualifyQuoted(schema, name, quoteIdent);
const caps = DIALECTS.PostgreSQL.objects.indexes;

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
  };
}

export function indexDraftFrom(index: IndexDefinition): IndexDraft {
  const keys: IndexKeyDraft[] = index.keys?.length
    ? index.keys.map((key) => ({
        kind: key.isExpression ? 'expression' : 'column',
        value: key.expression,
        descending: key.descending,
        nulls: key.nullsFirst === undefined ? 'default' : key.nullsFirst ? 'first' : 'last',
        opclass: key.opclass ?? '',
        collation: key.collation ?? '',
      }))
    : index.columns.map((column) => emptyKeyDraft(column));
  return {
    name: index.name,
    method: index.type.toLowerCase(),
    unique: index.isUnique,
    keys,
    include: [...(index.includeColumns ?? [])],
    predicate: index.predicate ?? '',
    nullsNotDistinct: Boolean(index.nullsNotDistinct),
    storageParams: (index.storageParams ?? []).map((param) => ({ ...param })),
    tablespace: index.tablespace ?? '',
    concurrently: false,
    ifNotExists: false,
  };
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

function truncateBytes(value: string, max: number): string {
  let out = value;
  while (byteLength(out) > max) out = out.slice(0, -1);
  return out;
}

/** Index and table names in the table's schema, which share one namespace. */
function namesInSchema(ctx: IndexContext): Set<string> {
  const names = new Set<string>();
  for (const table of ctx.tables) {
    if (table.schema !== ctx.table.schema) continue;
    names.add(table.name);
    for (const index of table.indexes) names.add(index.name);
  }
  for (const index of ctx.table.indexes) names.add(index.name);
  names.add(ctx.table.name);
  return names;
}

/** PostgreSQL's own pattern: `table_col1_col2_idx` (`_key` when unique). */
export function suggestIndexName(draft: IndexDraft, ctx: IndexContext): string {
  const parts = draft.keys
    .filter((key) => key.value.trim())
    .map((key) => (key.kind === 'column' ? key.value.trim() : 'expr'));
  const suffix = draft.unique ? 'key' : 'idx';
  const stem = [ctx.table.name, ...parts].join('_');
  const taken = namesInSchema(ctx);
  for (let n = 0; ; n += 1) {
    const tail = `_${suffix}${n === 0 ? '' : n}`;
    const candidate = truncateBytes(stem, caps.maxNameBytes - byteLength(tail)) + tail;
    if (!taken.has(candidate)) return candidate;
  }
}

function checkStorageParam(
  param: { name: string; value: string },
  spec: StorageParamSpec | undefined,
  methodLabel: string,
  t: T
): string | null {
  if (!spec) return t('schema.ddl.index.noStorageParam', { method: methodLabel, name: param.name });
  const value = param.value.trim();
  if (spec.kind === 'integer') {
    const n = Number(value);
    const inRange =
      /^\d+$/.test(value) &&
      (spec.min === undefined || n >= spec.min) &&
      (spec.max === undefined || n <= spec.max);
    return inRange
      ? null
      : t('schema.ddl.index.integerParam', {
          name: spec.name,
          min: String(spec.min),
          max: String(spec.max),
        });
  }
  if (spec.kind === 'boolean') {
    return /^(on|off|true|false)$/i.test(value)
      ? null
      : t('schema.ddl.index.booleanParam', { name: spec.name });
  }
  return spec.values?.includes(value.toLowerCase())
    ? null
    : t('schema.ddl.index.enumParam', { name: spec.name, values: spec.values?.join(', ') ?? '' });
}

export function validateIndex(
  draft: IndexDraft,
  ctx: IndexContext,
  original?: IndexDefinition,
  t: T = tEn
): string[] {
  const errors: string[] = [];
  const version = ctx.serverVersionNum;
  const name = draft.name.trim();
  const tableLabel = `${ctx.table.schema}.${ctx.table.name}`;
  if (!name) errors.push(t('schema.ddl.index.nameRequired'));
  else if (byteLength(name) > caps.maxNameBytes) {
    errors.push(t('schema.ddl.index.nameTooLong', { max: String(caps.maxNameBytes) }));
  } else if (name !== original?.name && namesInSchema(ctx).has(name)) {
    errors.push(t('schema.ddl.index.nameTaken', { name, schema: ctx.table.schema }));
  }

  const keys = draft.keys;
  if (keys.length === 0) errors.push(t('schema.ddl.index.addKey'));
  const columnNames = new Set(ctx.table.columns.map((column) => column.name));
  for (const key of keys) {
    if (!key.value.trim()) {
      errors.push(
        key.kind === 'column'
          ? t('schema.ddl.index.chooseColumn')
          : t('schema.ddl.index.expressionEmpty')
      );
    } else if (key.kind === 'column' && !columnNames.has(key.value)) {
      errors.push(t('schema.ddl.index.columnMissing', { column: key.value, table: tableLabel }));
    }
  }
  for (const column of draft.include) {
    if (!columnNames.has(column)) {
      errors.push(t('schema.ddl.index.columnMissing', { column, table: tableLabel }));
    }
  }

  const method = indexMethod(caps, draft.method);
  if (!method) {
    errors.push(t('schema.ddl.index.unknownMethod', { method: draft.method }));
    return errors;
  }
  if (draft.unique && !method.unique) {
    errors.push(t('schema.ddl.index.notUnique', { method: method.label }));
  }
  if (!method.ordering && keys.some((key) => key.descending || key.nulls !== 'default')) {
    errors.push(t('schema.ddl.index.noOrdering', { method: method.label }));
  }
  if (!method.multiColumn && keys.length > 1) {
    errors.push(t('schema.ddl.index.singleKey', { method: method.label }));
  }
  if (draft.include.length > 0 && !methodSupportsInclude(method, version)) {
    errors.push(t('schema.ddl.index.noInclude', { method: method.label }));
  }
  if (draft.nullsNotDistinct) {
    if (!draft.unique) errors.push(t('schema.ddl.index.nndUnique'));
    else if (!versionAtLeast(version, caps.nullsNotDistinctMinVersion)) {
      errors.push(t('schema.ddl.index.nndVersion'));
    }
  }
  const specs = storageParamsFor(method, version);
  for (const param of draft.storageParams) {
    const error = checkStorageParam(
      param,
      specs.find((spec) => spec.name === param.name),
      method.label,
      t
    );
    if (error && !errors.includes(error)) errors.push(error);
  }
  return errors;
}

function keySql(key: IndexKeyDraft): string {
  const parts = [key.kind === 'column' ? quoteIdent(key.value) : `(${key.value.trim()})`];
  if (key.collation.trim()) parts.push(`COLLATE ${key.collation.trim()}`);
  if (key.opclass.trim()) parts.push(key.opclass.trim());
  if (key.descending) parts.push('DESC');
  if (key.nulls !== 'default') parts.push(`NULLS ${key.nulls.toUpperCase()}`);
  return parts.join(' ');
}

function createStatement(draft: IndexDraft, table: TableSchema, name: string, concurrently: boolean) {
  const head = [
    'CREATE',
    draft.unique ? 'UNIQUE INDEX' : 'INDEX',
    concurrently ? 'CONCURRENTLY' : '',
    draft.ifNotExists ? 'IF NOT EXISTS' : '',
    quoteIdent(name),
    'ON',
    qualifyTable(table.schema, table.name),
    `USING ${draft.method.toLowerCase()}`,
  ];
  let sql = `${head.filter(Boolean).join(' ')} (${draft.keys.map(keySql).join(', ')})`;
  if (draft.include.length > 0) sql += ` INCLUDE (${draft.include.map(quoteIdent).join(', ')})`;
  if (draft.unique && draft.nullsNotDistinct) sql += ' NULLS NOT DISTINCT';
  if (draft.storageParams.length > 0) {
    sql += ` WITH (${draft.storageParams.map((p) => `${p.name} = ${p.value.trim()}`).join(', ')})`;
  }
  if (draft.tablespace.trim()) sql += ` TABLESPACE ${quoteIdent(draft.tablespace.trim())}`;
  if (draft.predicate.trim()) sql += ` WHERE ${draft.predicate.trim()}`;
  return `${sql};`;
}

function refuse(reason: string): DdlResult {
  return { ok: false, reason };
}

function constraintRefusal(index: IndexDefinition, t: T): DdlResult | null {
  if (!index.constraint) return null;
  return refuse(
    t('schema.ddl.index.constraintManaged', {
      kind: t(`schema.ddl.index.constraintKind.${index.constraint.kind}`),
      name: index.constraint.name,
    })
  );
}

export function createIndex(draft: IndexDraft, ctx: IndexContext, t: T = tEn): DdlResult {
  const errors = validateIndex(draft, ctx, undefined, t);
  if (errors.length > 0) return refuse(errors[0]);
  const warnings = draft.concurrently
    ? [t('schema.ddl.index.buildConcurrently')]
    : [t('schema.ddl.index.buildBlocks')];
  return {
    ok: true,
    mode: 'create',
    statements: [createStatement(draft, ctx.table, draft.name.trim(), draft.concurrently)],
    transactional: !draft.concurrently,
    warnings,
  };
}

function sameKeys(left: IndexKeyDraft[], right: IndexKeyDraft[]): boolean {
  return (
    left.length === right.length &&
    left.every((key, i) => {
      const other = right[i];
      return (
        key.kind === other.kind &&
        key.value.trim() === other.value.trim() &&
        key.descending === other.descending &&
        key.nulls === other.nulls &&
        key.opclass.trim() === other.opclass.trim() &&
        key.collation.trim() === other.collation.trim()
      );
    })
  );
}

function isStructuralChange(before: IndexDraft, after: IndexDraft): boolean {
  return (
    before.method.toLowerCase() !== after.method.toLowerCase() ||
    before.unique !== after.unique ||
    !sameKeys(before.keys, after.keys) ||
    before.include.join('\u0000') !== after.include.join('\u0000') ||
    before.predicate.trim() !== after.predicate.trim() ||
    (after.unique && before.nullsNotDistinct !== after.nullsNotDistinct)
  );
}

/**
 * ALTER INDEX can rename, change storage parameters and move tablespaces.
 * Anything else means building a new index.
 */
export function planIndexChange(
  original: IndexDefinition,
  draft: IndexDraft,
  ctx: IndexContext,
  t: T = tEn
): DdlResult {
  const refusal = constraintRefusal(original, t);
  if (refusal) return refusal;
  const errors = validateIndex(draft, ctx, original, t);
  if (errors.length > 0) return refuse(errors[0]);

  const before = indexDraftFrom(original);
  const oldQualified = qualifyTable(ctx.table.schema, original.name);
  const newName = draft.name.trim();

  if (isStructuralChange(before, draft)) {
    if (!draft.concurrently) {
      return {
        ok: true,
        mode: 'recreate',
        statements: [
          `DROP INDEX ${oldQualified};`,
          createStatement({ ...draft, ifNotExists: false }, ctx.table, newName, false),
        ],
        transactional: true,
        warnings: [t('schema.ddl.index.rebuildInTransaction')],
      };
    }
    const renamed = newName !== original.name;
    const buildName = renamed
      ? newName
      : truncateBytes(newName, caps.maxNameBytes - 4) + '_new';
    const statements = [
      createStatement({ ...draft, ifNotExists: false }, ctx.table, buildName, true),
      `DROP INDEX CONCURRENTLY ${oldQualified};`,
    ];
    if (!renamed) {
      statements.push(
        `ALTER INDEX ${qualifyTable(ctx.table.schema, buildName)} RENAME TO ${quoteIdent(newName)};`
      );
    }
    return {
      ok: true,
      mode: 'recreate',
      statements,
      transactional: false,
      warnings: [
        t(
          renamed
            ? 'schema.ddl.index.rebuildConcurrentlyRenamed'
            : 'schema.ddl.index.rebuildConcurrentlySwapped',
          { name: buildName }
        ),
      ],
    };
  }

  const statements: string[] = [];
  const oldParams = new Map(before.storageParams.map((p) => [p.name, p.value.trim()]));
  const newParams = new Map(draft.storageParams.map((p) => [p.name, p.value.trim()]));
  const set = [...newParams].filter(([name, value]) => oldParams.get(name) !== value);
  const reset = [...oldParams.keys()].filter((name) => !newParams.has(name));
  if (set.length > 0) {
    statements.push(
      `ALTER INDEX ${oldQualified} SET (${set.map(([name, value]) => `${name} = ${value}`).join(', ')});`
    );
  }
  if (reset.length > 0) statements.push(`ALTER INDEX ${oldQualified} RESET (${reset.join(', ')});`);
  if (before.tablespace.trim() !== draft.tablespace.trim()) {
    const target = draft.tablespace.trim() ? quoteIdent(draft.tablespace.trim()) : 'pg_default';
    statements.push(`ALTER INDEX ${oldQualified} SET TABLESPACE ${target};`);
  }
  if (newName !== original.name) {
    statements.push(`ALTER INDEX ${oldQualified} RENAME TO ${quoteIdent(newName)};`);
  }
  const warnings: string[] = [];
  if (statements.some((sql) => sql.includes('SET TABLESPACE'))) {
    warnings.push(t('schema.ddl.index.moveRewrites'));
  }
  if (set.length > 0 || reset.length > 0) {
    warnings.push(t('schema.ddl.index.paramsApplyToNew'));
  }
  const plan: DdlPlan = {
    ok: true,
    mode: statements.length === 0 ? 'none' : 'alter',
    statements,
    transactional: true,
    warnings,
  };
  return plan;
}

export function dropIndex(
  index: IndexDefinition,
  table: TableSchema,
  opts: { concurrently: boolean },
  t: T = tEn
): DdlResult {
  const refusal = constraintRefusal(index, t);
  if (refusal) return refusal;
  const concurrently = opts.concurrently ? 'CONCURRENTLY ' : '';
  return {
    ok: true,
    mode: 'drop',
    statements: [`DROP INDEX ${concurrently}${qualifyTable(table.schema, index.name)};`],
    transactional: !opts.concurrently,
    warnings: [],
  };
}
