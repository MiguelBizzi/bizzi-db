import type {
  PendingCellUpdate,
  PendingImport,
  PendingModifications,
  PendingRowDelete,
  PendingRowInsert,
  TableSchema,
} from '../types';
import type { DatabaseDialect } from '../types';
import { tEn, type T } from '../i18n';
import { tableDdlFor } from './ddl/registry';
import { ident, moduleFor, qualify, stringLiteral, wrapTransaction } from './dialectQuote';
import { importPreviewSql, reopensTransaction, sqlForImport } from './pendingImport';
import { primaryKeyColumns, rowKeyEntries, rowKeyOf, rowKeyText } from './rowKey';

export type PendingChangeKind = 'insert' | 'update' | 'delete' | 'truncate' | 'drop' | 'import';

export type PendingChangeRef =
  | { kind: 'insert'; tableId: string; tempId: string }
  | { kind: 'update'; tableId: string; rowId: string }
  | { kind: 'delete'; tableId: string; rowId: string }
  | { kind: 'truncate'; tableId: string }
  | { kind: 'drop'; tableId: string }
  | { kind: 'import'; tableId: string; importId: string };

export interface UpdateRowChange {
  rowId: string;
  primaryKeyValue: unknown;
  cells: PendingCellUpdate[];
}

export interface TablePendingBundle {
  tableId: string;
  table?: TableSchema;
  tableName: string;
  schema: string;
  inserts: PendingRowInsert[];
  updateRows: UpdateRowChange[];
  deletes: PendingRowDelete[];
  tableAction?: 'truncate' | 'drop' | null;
  imports: PendingImport[];
}

export const emptyPending = (): PendingModifications => ({
  updates: [],
  inserts: [],
  deletes: [],
  tableAction: null,
});

export function stageTableAction(
  _pending: PendingModifications,
  action: 'truncate' | 'drop'
): PendingModifications {
  return {
    updates: [],
    inserts: [],
    deletes: [],
    tableAction: action,
  };
}

/** The drawer's wording for a staged empty or drop; `nouns` are the engine's (`Collection`, `Documents`). */
export function tableActionCopy(
  action: 'truncate' | 'drop',
  nouns: { container: string; records: string } = { container: 'Table', records: 'Rows' },
  t: T = tEn,
): { group: string; title: string; detail: string } {
  // The engine's English nouns only pick the wording; each locale writes its own sentence, since a
  // noun spliced into one reads wrong where nouns carry gender.
  const scope = nouns.container === 'Table' && nouns.records === 'Rows' ? 'lib.pending.relational' : 'lib.pending.collection';
  const kind = action === 'drop' ? 'drop' : 'empty';
  return {
    group: t(`${scope}.${kind}Group`),
    title: t(`${scope}.${kind}Title`),
    detail: t(`${scope}.${kind}Detail`),
  };
}

export function pendingSummary(total: number, t: T = tEn): string {
  if (total === 0) return t('pending.summary.none');
  return t('pending.summary.waiting', { count: total, amount: String(total) });
}

export function changeKey(ref: PendingChangeRef): string {
  if (ref.kind === 'insert') return `insert:${ref.tableId}:${ref.tempId}`;
  if (ref.kind === 'truncate' || ref.kind === 'drop') return `${ref.kind}:${ref.tableId}`;
  if (ref.kind === 'import') return `import:${ref.tableId}:${ref.importId}`;
  return `${ref.kind}:${ref.tableId}:${ref.rowId}`;
}

/** A Pending Changes drawer confirmation that a menu command opens the drawer with, already armed. */
export type PendingConfirm = 'commit' | 'discard';

/** The confirmation the Commit / Discard Pending Changes menu commands arm; null for anything else. */
export function pendingConfirmForCommand(commandId: string): PendingConfirm | null {
  if (commandId === 'query.commit') return 'commit';
  if (commandId === 'query.discard') return 'discard';
  return null;
}

/** The drawer's armed key for a confirmation: its "Approve all" or "Cancel all" footer button. */
export function armedKeyForConfirm(confirm: PendingConfirm | null | undefined): string | null {
  if (confirm === 'commit') return 'approve-all';
  if (confirm === 'discard') return 'cancel-all';
  return null;
}

export function stageCellUpdate(
  pending: PendingModifications,
  key: unknown,
  columnName: string,
  oldValue: unknown,
  newValue: unknown,
): PendingModifications {
  const rowId = rowKeyText(key);
  const updates = [...pending.updates];
  const existing = updates.findIndex(
    (cell) => rowKeyText(cell.primaryKeyValue) === rowId && cell.columnName === columnName,
  );
  if (existing === -1) updates.push({ rowId, primaryKeyValue: key, columnName, oldValue, newValue });
  else updates[existing] = { ...updates[existing], newValue };
  return { ...pending, updates };
}

export function stageRowDeletes(
  pending: PendingModifications,
  table: TableSchema,
  keys: unknown[],
  rows: Record<string, unknown>[],
): PendingModifications {
  const keyColumns = primaryKeyColumns(table);
  const staged = new Set(pending.deletes.map((row) => rowKeyText(row.primaryKeyValue)));
  const additions = keys
    .filter((key) => !staged.has(rowKeyText(key)))
    .map((key) => {
      const rowId = rowKeyText(key);
      const row = rows.find((candidate) => rowKeyText(rowKeyOf(keyColumns, candidate)) === rowId);
      return { rowId, primaryKeyValue: key, rowData: { ...row } };
    });
  return { ...pending, deletes: [...pending.deletes, ...additions] };
}

/**
 * The first table with a staged edit or delete whose row its primary key no longer identifies, such as
 * after the key was dropped elsewhere. The SQL below leaves those changes out, so applying must stop.
 */
export function unidentifiedRowTable(bundles: TablePendingBundle[]): string | null {
  const bundle = bundles.find(({ table, updateRows, deletes }) =>
    [...updateRows, ...deletes].some((row) => !rowKeyEntries(table, row.primaryKeyValue)),
  );
  return bundle ? `${bundle.schema}.${bundle.tableName}` : null;
}

export function hasPending(mods: PendingModifications): boolean {
  return (
    mods.updates.length + mods.inserts.length + mods.deletes.length + (mods.imports?.length ?? 0) > 0 ||
    Boolean(mods.tableAction)
  );
}

export function groupUpdateRows(updates: PendingCellUpdate[]): UpdateRowChange[] {
  const byRow = new Map<string, UpdateRowChange>();
  for (const cell of updates) {
    const rowId = rowKeyText(cell.primaryKeyValue);
    const existing = byRow.get(rowId);
    if (existing) {
      existing.cells.push(cell);
    } else {
      byRow.set(rowId, {
        rowId,
        primaryKeyValue: cell.primaryKeyValue,
        cells: [cell],
      });
    }
  }
  return [...byRow.values()];
}

export function flattenPending(
  pendingByTable: Record<string, PendingModifications>,
  tables: TableSchema[],
  defaultSchema = 'public',
): TablePendingBundle[] {
  const bundles: TablePendingBundle[] = [];
  for (const [tableId, mods] of Object.entries(pendingByTable)) {
    if (!hasPending(mods)) continue;
    const table = tables.find((candidate) => candidate.id === tableId);
    bundles.push({
      tableId,
      table,
      tableName: table?.name || tableId,
      schema: table?.schema || defaultSchema,
      inserts: mods.inserts,
      updateRows: groupUpdateRows(mods.updates),
      deletes: mods.deletes,
      tableAction: mods.tableAction ?? null,
      imports: mods.imports ?? [],
    });
  }
  return bundles;
}

export function countPendingChanges(
  pendingByTable: Record<string, PendingModifications>
): number {
  return Object.values(pendingByTable).reduce((total, mods) => {
    return (
      total +
      groupUpdateRows(mods.updates).length +
      mods.inserts.length +
      mods.deletes.length +
      (mods.imports?.length ?? 0) +
      (mods.tableAction ? 1 : 0)
    );
  }, 0);
}

export const SET_COLUMN_DEFAULT = Object.freeze({ __kind: 'columnDefault' as const });

export function isSetColumnDefault(value: unknown): boolean {
  return value === SET_COLUMN_DEFAULT;
}

export function formatCellValue(value: unknown): string {
  if (isSetColumnDefault(value)) return 'DEFAULT';
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  const text = String(value);
  return text.length > 80 ? `${text.slice(0, 77)}…` : text;
}

function sqlLiteral(dialect: DatabaseDialect, value: unknown): string {
  if (isSetColumnDefault(value)) return 'DEFAULT';
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'boolean') return moduleFor(dialect).booleanLiteral(value);
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'bigint') return String(value);
  if (typeof value === 'object') {
    return moduleFor(dialect).quoteLiteral(JSON.stringify(value));
  }
  return stringLiteral(dialect, String(value));
}

function qualifiedName(dialect: DatabaseDialect, bundle: TablePendingBundle): string {
  return qualify(dialect, bundle.schema, bundle.tableName);
}

export function sqlForInsert(
  bundle: TablePendingBundle,
  insert: PendingRowInsert,
  dialect: DatabaseDialect,
): string {
  const entries = Object.entries(insert.data).filter(
    ([, value]) => value !== null && value !== undefined
  );
  const qualified = qualifiedName(dialect, bundle);
  if (entries.length === 0) {
    return `INSERT INTO ${qualified} ${moduleFor(dialect).emptyInsert};`;
  }
  const cols = entries.map(([column]) => ident(dialect, column)).join(', ');
  const vals = entries.map(([, value]) => sqlLiteral(dialect, value)).join(', ');
  const sql = `INSERT INTO ${qualified} (${cols}) VALUES (${vals});`;
  const explicitIdentity =
    moduleFor(dialect).capabilities.identityColumns &&
    bundle.table?.columns.some(
      (column) => column.identity && entries.some(([name]) => name === column.name),
    );
  if (!explicitIdentity) return sql;
  return `SET IDENTITY_INSERT ${qualified} ON;\n${sql}\nSET IDENTITY_INSERT ${qualified} OFF;`;
}

/** `null` when the row cannot be identified; a statement without its whole key would hit other rows. */
function whereRow(
  bundle: TablePendingBundle,
  key: unknown,
  dialect: DatabaseDialect,
): string | null {
  const entries = rowKeyEntries(bundle.table, key);
  if (!entries) return null;
  return entries
    .map(([column, value]) => `${ident(dialect, column)} = ${sqlLiteral(dialect, value)}`)
    .join(' AND ');
}

export function sqlForUpdateRow(
  bundle: TablePendingBundle,
  row: UpdateRowChange,
  dialect: DatabaseDialect,
): string {
  const where = whereRow(bundle, row.primaryKeyValue, dialect);
  if (!where) return '';
  const sets = row.cells
    .map((cell) => `${ident(dialect, cell.columnName)} = ${sqlLiteral(dialect, cell.newValue)}`)
    .join(', ');
  return `UPDATE ${qualifiedName(dialect, bundle)} SET ${sets} WHERE ${where};`;
}

export function sqlForDelete(
  bundle: TablePendingBundle,
  row: PendingRowDelete,
  dialect: DatabaseDialect,
): string {
  const where = whereRow(bundle, row.primaryKeyValue, dialect);
  if (!where) return '';
  return `DELETE FROM ${qualifiedName(dialect, bundle)} WHERE ${where};`;
}

function tableActionSql(
  dialect: DatabaseDialect,
  bundle: TablePendingBundle,
  kind: 'truncate' | 'drop',
): string {
  const ddl = tableDdlFor(dialect);
  const table = { schema: bundle.schema, name: bundle.tableName };
  if (!ddl) return '';
  return kind === 'truncate' ? ddl.buildTruncateTableSql(table) : ddl.buildDropTableSql(table);
}

export function sqlForChange(
  bundle: TablePendingBundle,
  ref: PendingChangeRef,
  dialect: DatabaseDialect,
): string | null {
  if (ref.kind === 'insert') {
    const insert = bundle.inserts.find((row) => row.tempId === ref.tempId);
    return insert ? sqlForInsert(bundle, insert, dialect) : null;
  }
  if (ref.kind === 'update') {
    const row = bundle.updateRows.find((candidate) => candidate.rowId === ref.rowId);
    return row ? sqlForUpdateRow(bundle, row, dialect) : null;
  }
  if (ref.kind === 'truncate' || ref.kind === 'drop') {
    if (bundle.tableAction !== ref.kind) return null;
    return tableActionSql(dialect, bundle, ref.kind);
  }
  if (ref.kind === 'import') {
    const item = bundle.imports.find((candidate) => candidate.id === ref.importId);
    const sql = item && sqlForImport(bundle, item, dialect);
    return sql ? wrapTransaction(dialect, sql) : null;
  }
  const row = bundle.deletes.find((candidate) => rowKeyText(candidate.primaryKeyValue) === ref.rowId);
  return row ? sqlForDelete(bundle, row, dialect) : null;
}

/** A change as Query mode shows it: an import is cut to its first rows, because its SQL can be about 50 MB. */
export function previewForChange(
  bundle: TablePendingBundle,
  ref: PendingChangeRef,
  dialect: DatabaseDialect,
): string | null {
  if (ref.kind !== 'import') return sqlForChange(bundle, ref, dialect);
  const item = bundle.imports.find((candidate) => candidate.id === ref.importId);
  return item ? importPreviewSql(bundle, item, dialect) : null;
}

function rowScript(
  bundles: TablePendingBundle[],
  dialect: DatabaseDialect,
  importSql: typeof sqlForImport,
): string {
  const rows = (bundle: TablePendingBundle) => [
    ...bundle.inserts.map((row) => sqlForInsert(bundle, row, dialect)),
    ...bundle.updateRows.map((row) => sqlForUpdateRow(bundle, row, dialect)),
    ...bundle.deletes.map((row) => sqlForDelete(bundle, row, dialect)),
  ];
  const action = (bundle: TablePendingBundle) =>
    bundle.tableAction ? tableActionSql(dialect, bundle, bundle.tableAction) : '';
  const imports = (bundle: TablePendingBundle) => bundle.imports.map((item) => importSql(bundle, item, dialect));
  // Emptying a table midway would commit the changes before it, and retrying a failed apply would run
  // those again. So every table is emptied first, and the rest shares one new transaction.
  const statements = reopensTransaction(bundles, dialect)
    ? [
        ...bundles.filter((bundle) => bundle.tableAction).flatMap((bundle) => [...rows(bundle), action(bundle)]),
        moduleFor(dialect).transaction.begin,
        ...bundles.flatMap((bundle) => [...(bundle.tableAction ? [] : rows(bundle)), ...imports(bundle)]),
      ]
    : bundles.flatMap((bundle) => [...rows(bundle), action(bundle), ...imports(bundle)]);
  return statements.filter(Boolean).join('\n');
}

export function sqlForBundle(
  bundle: TablePendingBundle,
  dialect: DatabaseDialect,
): string {
  return rowScript([bundle], dialect, sqlForImport);
}

export function rowStatementsForAll(
  bundles: TablePendingBundle[],
  dialect: DatabaseDialect,
): string {
  return rowScript(bundles, dialect, sqlForImport);
}

/** `rowStatementsForAll` for the screen and the clipboard, with imports cut to their first rows. */
export function previewForAll(bundles: TablePendingBundle[], dialect: DatabaseDialect): string {
  return rowScript(bundles, dialect, importPreviewSql);
}

export function sqlForAll(
  bundles: TablePendingBundle[],
  dialect: DatabaseDialect,
): string {
  const body = rowStatementsForAll(bundles, dialect);
  if (!body) return '';
  return wrapTransaction(dialect, body);
}

export function removeChange(
  pending: PendingModifications,
  ref: PendingChangeRef
): PendingModifications {
  if (ref.kind === 'insert') {
    return { ...pending, inserts: pending.inserts.filter((row) => row.tempId !== ref.tempId) };
  }
  if (ref.kind === 'update') {
    const next = {
      ...pending,
      updates: pending.updates.filter((cell) => rowKeyText(cell.primaryKeyValue) !== ref.rowId),
    };
    if (!pending.documentOriginals) return next;
    // A later edit of this document must snapshot it afresh.
    const { [ref.rowId]: _, ...originals } = pending.documentOriginals;
    return { ...next, documentOriginals: originals };
  }
  if (ref.kind === 'truncate' || ref.kind === 'drop') {
    return { ...pending, tableAction: null };
  }
  if (ref.kind === 'import') {
    return { ...pending, imports: pending.imports?.filter((item) => item.id !== ref.importId) };
  }
  return {
    ...pending,
    deletes: pending.deletes.filter((row) => rowKeyText(row.primaryKeyValue) !== ref.rowId),
  };
}

/** The part of `pending` that approving `ref` sends to the database. */
export function changePart(pending: PendingModifications, ref: PendingChangeRef): PendingModifications {
  switch (ref.kind) {
    case 'insert':
      return { ...emptyPending(), inserts: pending.inserts.filter((row) => row.tempId === ref.tempId) };
    case 'update':
      return {
        ...emptyPending(),
        updates: pending.updates.filter((cell) => rowKeyText(cell.primaryKeyValue) === ref.rowId),
      };
    case 'delete':
      return {
        ...emptyPending(),
        deletes: pending.deletes.filter((row) => rowKeyText(row.primaryKeyValue) === ref.rowId),
      };
    case 'import':
      return { ...emptyPending(), imports: pending.imports?.filter((item) => item.id === ref.importId) };
    default:
      return stageTableAction(pending, ref.kind);
  }
}

/** `current` less what was `applied`; a cell given another value since then stays staged. */
export function withoutAppliedChanges(
  current: PendingModifications,
  applied: PendingModifications,
): PendingModifications {
  // Later edits to a dropped table have nothing left to run against.
  if (applied.tableAction === 'drop') return emptyPending();
  const inserts = new Set(applied.inserts.map((row) => row.tempId));
  const imports = new Set(applied.imports?.map((item) => item.id));
  const deletes = new Set(applied.deletes.map((row) => rowKeyText(row.primaryKeyValue)));
  return {
    ...current,
    updates: current.updates.filter(
      (cell) =>
        !applied.updates.some(
          (sent) =>
            sent.columnName === cell.columnName &&
            rowKeyText(sent.primaryKeyValue) === rowKeyText(cell.primaryKeyValue) &&
            Object.is(sent.newValue, cell.newValue),
        ),
    ),
    inserts: current.inserts.filter((row) => !inserts.has(row.tempId)),
    deletes: current.deletes.filter((row) => !deletes.has(rowKeyText(row.primaryKeyValue))),
    tableAction: current.tableAction === applied.tableAction ? null : current.tableAction,
    ...(current.imports && { imports: current.imports.filter((item) => !imports.has(item.id)) }),
  };
}

export function withoutApplied(
  current: Record<string, PendingModifications>,
  applied: Record<string, PendingModifications>,
): Record<string, PendingModifications> {
  return Object.fromEntries(
    Object.entries(current)
      .map(([tableId, mods]) => [
        tableId,
        applied[tableId] ? withoutAppliedChanges(mods, applied[tableId]) : mods,
      ] as const)
      .filter(([, mods]) => hasPending(mods)),
  );
}
