import { describe, expect, test } from 'bun:test';
import type { ImportDragEvent } from '@db/shared';
import type { CollectionSchema, PendingModifications, TableSchema } from '../../types';
import { tEn } from '../../i18n';
import { emptyPending } from '../pendingChanges';
import { dropOutcome, importBlockedReason, needsProductionConfirm, stageState, type ImportTarget } from './importTarget';
import type { ScanResult } from './scanImport';

const table = (extra: Partial<TableSchema> = {}): ImportTarget => ({
  kind: 'table',
  table: {
    id: 'public.users',
    schema: 'public',
    name: 'users',
    rowCount: 0,
    sizeMb: 0,
    tags: [],
    columns: [],
    indexes: [],
    createdAt: '',
    updatedAt: '',
    ...extra,
  },
});
const collection = (kind: CollectionSchema['kind']): ImportTarget => ({
  kind: 'collection',
  collection: { id: 'shop.users', database: 'shop', name: 'users', kind, capped: false, indexes: [] },
});
const pending = (extra: Partial<PendingModifications>): PendingModifications => ({ ...emptyPending(), ...extra });

describe('importBlockedReason', () => {
  test('a plain table and a plain collection take an import', () => {
    expect(importBlockedReason(table(), undefined, tEn)).toBeNull();
    expect(importBlockedReason(table(), pending({ tableAction: 'truncate' }), tEn)).toBeNull();
    expect(importBlockedReason(collection('collection'), undefined, tEn)).toBeNull();
  });

  test('a managed table with writable rows takes an import', () => {
    expect(importBlockedReason(table({ managed: true }), undefined, tEn)).toBeNull();
  });

  test('a table with read-only rows gives the reason the grid gives', () => {
    expect(importBlockedReason(table({ managed: true, rowsReadOnly: true }), undefined, tEn)).toBe(
      tEn('table.toolbar.platformReadOnly'),
    );
  });

  test('views and time series cannot be imported into', () => {
    expect(importBlockedReason(table({ isView: true }), undefined, tEn)).toBe('Cannot import into a view');
    expect(importBlockedReason(collection('view'), undefined, tEn)).toBe('Cannot import into a view');
    expect(importBlockedReason(collection('timeseries'), undefined, tEn)).toBe('Cannot import into a time series');
  });

  test('a staged drop blocks the import', () => {
    const dropped = pending({ tableAction: 'drop' });
    expect(importBlockedReason(table(), dropped, tEn)).toContain('Pending Changes');
    expect(importBlockedReason(collection('collection'), dropped, tEn)).toContain('Pending Changes');
  });
});

test('only a production connection asks twice', () => {
  expect(needsProductionConfirm('production')).toBe(true);
  expect(needsProductionConfirm('staging')).toBe(false);
  expect(needsProductionConfirm('development')).toBe(false);
  expect(needsProductionConfirm(undefined)).toBe(false);
});

describe('stageState', () => {
  const scan = (rowCount: number, errorRows: number): ScanResult => ({
    rowCount,
    errorRows,
    issueCount: errorRows * 2,
    issues: [],
    sample: [],
    payload: { kind: 'documents', documents: [] },
  });

  test('waits for the scan and for a mapping that can be imported', () => {
    expect(stageState(null, [], true)).toEqual({ ready: false });
    expect(stageState(scan(3, 0), [{ kind: 'nothingMapped' }], true)).toEqual({ ready: false });
  });

  test('rows with errors hold the import until they are skipped', () => {
    expect(stageState(scan(5, 2), [], false)).toEqual({ ready: false });
    expect(stageState(scan(5, 2), [], true)).toEqual({ ready: true, rows: 3 });
    expect(stageState(scan(5, 0), [], false)).toEqual({ ready: true, rows: 5 });
  });

  test('needs at least one valid row', () => {
    expect(stageState(scan(2, 2), [], true)).toEqual({ ready: false });
    expect(stageState(scan(0, 0), [], false)).toEqual({ ready: false });
  });
});

describe('dropOutcome', () => {
  const drop = (name: string, fileCount = 1): ImportDragEvent => ({
    phase: 'drop',
    x: 10,
    y: 20,
    file: { id: 'f1', name, sizeBytes: 3 },
    fileCount,
  });
  const outcome = (event: ImportDragEvent, target: ImportTarget | null = table(), blocked: string | null = null, modal = false) =>
    dropOutcome(event, target, blocked, modal, tEn);

  test('opens one supported file, whatever the case of its extension', () => {
    for (const name of ['a.csv', 'DATA.CSV', 'a.tsv', 'a.txt', 'a.Json', 'a.ndjson', 'a.jsonl']) {
      const event = drop(name);
      expect(outcome(event)).toEqual({ kind: 'open', file: event.file! });
    }
  });

  test('refuses several files at once', () => {
    expect(outcome(drop('a.csv', 2))).toEqual({ kind: 'refuse', reason: 'Drop one file at a time.' });
  });

  test('refuses a file that is not CSV, JSON or NDJSON', () => {
    for (const name of ['a.xlsx', 'csv', 'a.csv.zip']) {
      expect(outcome(drop(name))).toEqual({ kind: 'refuse', reason: 'Drop a CSV, JSON or NDJSON file.' });
    }
  });

  test('refuses a blocked target with its reason', () => {
    expect(outcome(drop('a.csv'), table(), 'Cannot import into a view')).toEqual({
      kind: 'refuse',
      reason: 'Cannot import into a view',
    });
  });

  test('ignores a drop outside a grid or behind a modal', () => {
    expect(outcome(drop('a.xlsx', 2), null)).toEqual({ kind: 'ignore' });
    expect(outcome(drop('a.csv'), table(), null, true)).toEqual({ kind: 'ignore' });
  });

  test('ignores events that carry no dropped file', () => {
    expect(outcome({ phase: 'drop', x: 0, y: 0, fileCount: 0 })).toEqual({ kind: 'ignore' });
    expect(outcome({ phase: 'over', x: 0, y: 0, fileCount: 0 })).toEqual({ kind: 'ignore' });
  });
});
