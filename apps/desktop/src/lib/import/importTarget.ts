import type { T } from '../../i18n';
import type { CollectionSchema, Environment, PendingModifications, TableSchema } from '../../types';
import { rowsReadOnlyReason } from '../schemaScope';
import type { MappingIssue } from './mapping';
import type { ScanResult } from './scanImport';

export type ImportTarget =
  | { kind: 'table'; table: TableSchema }
  | { kind: 'collection'; collection: CollectionSchema };

/** The key of the target's staged changes. */
export function importTargetId(target: ImportTarget): string {
  return target.kind === 'table' ? target.table.id : target.collection.id;
}

export function importTargetName(target: ImportTarget): string {
  return target.kind === 'table' ? `${target.table.schema}.${target.table.name}` : target.collection.id;
}

export function importBlockedReason(
  target: ImportTarget,
  pending: PendingModifications | undefined,
  t: T
): string | null {
  if (target.kind === 'table') {
    if (target.table.isView) return t('import.blocked.view');
    const readOnly = rowsReadOnlyReason(target.table, t);
    if (readOnly) return readOnly;
  } else if (target.collection.kind !== 'collection') {
    return t(target.collection.kind === 'view' ? 'import.blocked.view' : 'import.blocked.timeSeries');
  }
  return pending?.tableAction === 'drop' ? t('import.blocked.drop') : null;
}

export function needsProductionConfirm(environment: Environment): boolean {
  return environment === 'production';
}

export type StageState = { ready: true; rows: number } | { ready: false };

/** `scan` is `null` while the rows are being checked. */
export function stageState(
  scan: ScanResult | null,
  mappingIssues: MappingIssue[],
  skipErrors: boolean
): StageState {
  if (!scan || mappingIssues.length > 0) return { ready: false };
  if (scan.errorRows > 0 && !skipErrors) return { ready: false };
  const rows = scan.rowCount - scan.errorRows;
  return rows > 0 ? { ready: true, rows } : { ready: false };
}
