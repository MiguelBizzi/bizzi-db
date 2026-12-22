import { dialectMeta, type SqlFamily } from '@db/database';
import type { MessageKey } from '@db/i18n';
import type { DatabaseDialect } from '@db/shared';
import type { DesktopMessages } from '../locales';
import { tEn, type T } from '../i18n';

type Key = MessageKey<DesktopMessages>;
type KeysByFamily = Partial<Record<SqlFamily, Record<string, Key>>>;

// The engine metadata in @db/database holds English only, so each description and hint is looked
// up here by SQL family and id and falls back to the English the metadata carries.
const METHOD_DESCRIPTIONS: KeysByFamily = {
  PostgreSQL: {
    btree: 'schema.methods.postgres.btree',
    hash: 'schema.methods.postgres.hash',
    gist: 'schema.methods.postgres.gist',
    spgist: 'schema.methods.postgres.spgist',
    gin: 'schema.methods.postgres.gin',
    brin: 'schema.methods.postgres.brin',
  },
  MySQL: {
    btree: 'schema.methods.mysql.btree',
    hash: 'schema.methods.mysql.hash',
    fulltext: 'schema.methods.mysql.fulltext',
    spatial: 'schema.methods.mysql.spatial',
  },
  SQLServer: {
    nonclustered: 'schema.methods.sqlserver.nonclustered',
    clustered: 'schema.methods.sqlserver.clustered',
    'nonclustered columnstore': 'schema.methods.sqlserver.nonclusteredColumnstore',
    'clustered columnstore': 'schema.methods.sqlserver.clusteredColumnstore',
  },
};

const STORAGE_PARAM_HINTS: KeysByFamily = {
  PostgreSQL: {
    fillfactor: 'schema.storageParams.fillfactorPage',
    deduplicate_items: 'schema.storageParams.deduplicateItems',
    buffering: 'schema.storageParams.buffering',
    fastupdate: 'schema.storageParams.fastupdate',
    gin_pending_list_limit: 'schema.storageParams.ginPendingListLimit',
    pages_per_range: 'schema.storageParams.pagesPerRange',
    autosummarize: 'schema.storageParams.autosummarize',
  },
  SQLServer: {
    fillfactor: 'schema.storageParams.fillfactorLeaf',
    pad_index: 'schema.storageParams.padIndex',
    data_compression: 'schema.storageParams.dataCompression',
    ignore_dup_key: 'schema.storageParams.ignoreDupKey',
  },
};

const ONLINE_BUILD_HINTS: Partial<Record<SqlFamily, Key>> = {
  MySQL: 'schema.onlineBuild.mysql',
  SQLServer: 'schema.onlineBuild.sqlserver',
};

function lookup<V>(map: Partial<Record<SqlFamily, V>>, dialect: DatabaseDialect): V | undefined {
  const family = dialectMeta(dialect)?.family;
  return family && map[family];
}

export function methodDescription(
  method: { id: string; description: string },
  dialect: DatabaseDialect,
  t: T = tEn
): string {
  const key = lookup(METHOD_DESCRIPTIONS, dialect)?.[method.id];
  return key ? t(key) : method.description;
}

export function storageParamHint(
  spec: { name: string; hint: string },
  dialect: DatabaseDialect,
  t: T = tEn
): string {
  const key = lookup(STORAGE_PARAM_HINTS, dialect)?.[spec.name];
  return key ? t(key) : spec.hint;
}

export function onlineBuildHint(
  caps: { onlineBuildHint?: string },
  dialect: DatabaseDialect,
  t: T = tEn
): string {
  const key = lookup(ONLINE_BUILD_HINTS, dialect);
  if (key && caps.onlineBuildHint) return t(key);
  return caps.onlineBuildHint ?? t('schema.indexDrawer.onlineBuildHint');
}
