import React, { useEffect, useMemo, useState } from 'react';
import { OverlayPresence } from '../ui/OverlayPresence';
import { Drawer, DrawerPanel } from '../ui/Drawer';
import { CopyButton } from '../ui/CopyButton';
import { ErrorNotice } from '../ui/ErrorNotice';
import {
  Check,
  X,
  Code,
  Columns3,
  Copy,
  ListChecks,
  Plus,
  Pencil,
  Trash2,
  RotateCcw,
  ArrowRight,
  Table2,
  Eraser,
  Layers,
  AlertTriangle,
} from 'lucide-react';
import type { DatabaseDialect, PendingModifications, TableSchema } from '../../types';
import { dialectModule } from '@db/database';
import {
  PendingChangeRef,
  TablePendingBundle,
  armedKeyForConfirm,
  changeKey,
  countPendingChanges,
  flattenPending,
  formatCellValue,
  primaryKeyColumn,
  rowStatementsForAll,
  sqlForChange,
  type PendingConfirm,
} from '../../lib/pendingChanges';
import {
  applyAllScripts,
  schemaChangeScript,
  type StagedSchemaChange,
} from '../../lib/schemaQueue';

type ReviewMode = 'visual' | 'query';

interface PendingChangesDrawerProps {
  isOpen: boolean;
  pendingByTable: Record<string, PendingModifications>;
  schemaChanges: StagedSchemaChange[];
  tables: TableSchema[];
  dialect?: DatabaseDialect;
  applyingKey: string | null;
  applyingAll: boolean;
  statusMessage: string | null;
  errorMessage: string | null;
  onClose: () => void;
  onApprove: (ref: PendingChangeRef) => void;
  onCancel: (ref: PendingChangeRef) => void;
  onApproveAll: () => void;
  onCancelAll: () => void;
  onApproveSchema: (key: string) => void;
  onCancelSchema: (key: string) => void;
  initialConfirm?: PendingConfirm | null;
  /** A change's preview text in Query mode; SQL for the connection's dialect when absent. */
  changePreview?: (bundle: TablePendingBundle, ref: PendingChangeRef) => string | null;
  /** The Query mode script for every row change; the SQL apply script when absent. */
  scriptPreview?: (bundles: TablePendingBundle[]) => string;
  /** How a staged cell value reads; `formatCellValue` when absent. */
  formatValue?: (value: unknown) => string;
}

const PendingChangesDrawerBody: React.FC<PendingChangesDrawerProps> = ({
  isOpen,
  pendingByTable,
  schemaChanges,
  tables,
  dialect,
  applyingKey,
  applyingAll,
  statusMessage,
  errorMessage,
  onClose,
  onApprove,
  onCancel,
  onApproveAll,
  onCancelAll,
  onApproveSchema,
  onCancelSchema,
  initialConfirm,
  changePreview,
  scriptPreview,
  formatValue = formatCellValue,
}) => {
  const [mode, setMode] = useState<ReviewMode>('visual');
  const [copied, setCopied] = useState(false);
  // The body mounts afresh on every opening (OverlayPresence), so this reads the request once.
  const [initialArmed] = useState(() => armedKeyForConfirm(initialConfirm));
  const [armed, setArmed] = useState<string | null>(initialArmed);

  const bundles = useMemo(
    () => flattenPending(pendingByTable, tables, dialect ? dialectModule(dialect)?.defaultSchema : undefined),
    [pendingByTable, tables, dialect]
  );
  const total = countPendingChanges(pendingByTable) + schemaChanges.length;
  const transactionalDdl = dialect ? dialectModule(dialect)?.capabilities.transactionalDdl !== false : true;
  const allSql = useMemo(() => {
    if (scriptPreview) return scriptPreview(bundles);
    if (!dialect) return '';
    return applyAllScripts(rowStatementsForAll(bundles, dialect), schemaChanges, {
      transactionalDdl,
      dialect,
    }).join('\n\n');
  }, [bundles, schemaChanges, dialect, transactionalDdl, scriptPreview]);
  const preview = (bundle: TablePendingBundle, ref: PendingChangeRef): string =>
    (changePreview ? changePreview(bundle, ref) : dialect && sqlForChange(bundle, ref, dialect)) || '';
  const busy = applyingAll || applyingKey !== null;

  useEffect(() => {
    if (!isOpen) {
      setArmed(null);
      setMode('visual');
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!armed) return;
    const timeout = window.setTimeout(() => setArmed(null), 4000);
    return () => window.clearTimeout(timeout);
  }, [armed]);

  if (!isOpen) return null;

  const armOrRun = (key: string, action: () => void) => {
    if (armed === key) {
      setArmed(null);
      action();
      return;
    }
    setArmed(key);
  };

  const handleCopy = () => {
    if (!allSql) return;
    navigator.clipboard.writeText(allSql);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Drawer onScrimClick={onClose}>
      <DrawerPanel className="fixed inset-y-0 right-0 z-50 w-full max-w-xl bg-popover border-l border-border shadow-2xl flex flex-col font-sans select-none text-popover-foreground">
        <header className="px-4 py-3 border-b border-border bg-background/60 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <ListChecks className="w-4 h-4 text-amber-400 shrink-0" />
            <div className="min-w-0">
              <div className="font-mono text-xs font-bold text-foreground">
                Pending Changes
              </div>
              <div className="text-[10px] text-muted-foreground font-mono">
                {total === 0
                  ? 'Nothing staged'
                  : `${total} change${total === 1 ? '' : 's'} waiting for review`}
              </div>
              {!transactionalDdl && schemaChanges.length > 0 && (
                <p className="text-[10px] text-amber-400 mt-1">
                  Schema changes commit immediately on this server and cannot be rolled back. Row edits stay in one transaction.
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center rounded-lg border border-border bg-muted p-0.5">
              <ModeButton
                active={mode === 'visual'}
                onClick={() => setMode('visual')}
                icon={<Columns3 className="w-3 h-3" />}
                label="Visual"
              />
              <ModeButton
                active={mode === 'query'}
                onClick={() => setMode('query')}
                icon={<Code className="w-3 h-3" />}
                label="Query"
              />
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-lg hover:bg-accent text-muted-foreground hover:text-foreground"
              aria-label="Close pending changes"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {errorMessage && (
          <ErrorNotice
            message={errorMessage}
            className="px-4 py-2 text-[11px] font-mono border-b bg-rose-500/10 text-rose-300 border-rose-500/20"
          />
        )}
        {!errorMessage && statusMessage && (
          <div
            className="px-4 py-2 text-[11px] font-mono border-b bg-emerald-500/10 text-emerald-300 border-emerald-500/20 select-text"
          >
            {statusMessage}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-3 space-y-3">
          {total === 0 && (
            <div className="h-full min-h-64 flex flex-col items-center justify-center text-center px-8 gap-2">
              <ListChecks className="w-8 h-8 text-muted-foreground/50" />
              <p className="text-sm text-foreground font-medium">No pending changes</p>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Edit a cell, delete rows, or change a table, index, view or function.
                Staged work appears here until you approve or discard it.
              </p>
            </div>
          )}

          {mode === 'query' && total > 0 && (
            <div className="p-3 rounded-xl bg-background border border-amber-500/20 space-y-1.5">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-amber-400">
                <span>Full script</span>
                <CopyButton text={allSql} label="Copy script" className="-my-1 -mr-1" />
              </div>
              <pre className="select-text text-[11px] font-mono text-foreground/90 whitespace-pre-wrap break-all leading-relaxed">
                {allSql}
              </pre>
            </div>
          )}

          {schemaChanges.length > 0 && (
            <section className="space-y-2">
              <div className="flex items-center gap-1.5 px-1 text-[10px] uppercase tracking-wider font-bold text-muted-foreground font-mono">
                <Layers className="w-3 h-3" />
                <span>Schema changes · {schemaChanges.length}</span>
              </div>
              {schemaChanges.map((change) => {
                const key = `schema:${change.key}`;
                const kind =
                  change.action === 'drop' ? 'drop' : change.action === 'add' ? 'insert' : 'update';
                return (
                  <ChangeCard
                    key={key}
                    kind={kind}
                    badge={change.action === 'add' ? 'add' : change.action}
                    title={change.title}
                    sql={dialect ? schemaChangeScript(change, dialect) : ''}
                    mode={mode}
                    busy={busy}
                    applying={applyingKey === key}
                    armed={armed === key}
                    onArmApprove={() => armOrRun(key, () => onApproveSchema(change.key))}
                    onCancel={() => onCancelSchema(change.key)}
                  >
                    <SchemaChangeVisual change={change} />
                  </ChangeCard>
                );
              })}
            </section>
          )}

          {bundles.map((bundle) => (
            <section key={bundle.tableId} className="space-y-2">
              <div className="flex items-center gap-1.5 px-1 text-[10px] uppercase tracking-wider font-bold text-muted-foreground font-mono">
                <Table2 className="w-3 h-3" />
                <span className="truncate">
                  {bundle.schema}.{bundle.tableName}
                </span>
              </div>

              {bundle.inserts.length > 0 && (
                <KindGroup
                  kind="insert"
                  label={`Inserts · ${bundle.inserts.length}`}
                >
                  {bundle.inserts.map((insert) => {
                    const ref: PendingChangeRef = {
                      kind: 'insert',
                      tableId: bundle.tableId,
                      tempId: insert.tempId,
                    };
                    return (
                      <ChangeCard
                        key={changeKey(ref)}
                        kind="insert"
                        title="New row"
                        sql={preview(bundle, ref)}
                        mode={mode}
                        busy={busy}
                        applying={applyingKey === changeKey(ref)}
                        armed={armed === changeKey(ref)}
                        onArmApprove={() =>
                          armOrRun(changeKey(ref), () => onApprove(ref))
                        }
                        onCancel={() => onCancel(ref)}
                      >
                        <InsertVisual data={insert.data} formatValue={formatValue} />
                      </ChangeCard>
                    );
                  })}
                </KindGroup>
              )}

              {bundle.updateRows.length > 0 && (
                <KindGroup
                  kind="update"
                  label={`Updates · ${bundle.updateRows.length}`}
                >
                  {bundle.updateRows.map((row) => {
                    const ref: PendingChangeRef = {
                      kind: 'update',
                      tableId: bundle.tableId,
                      rowId: row.rowId,
                    };
                    const pk = primaryKeyColumn(bundle.table);
                    return (
                      <ChangeCard
                        key={changeKey(ref)}
                        kind="update"
                        title={`${pk} = ${formatCellValue(row.primaryKeyValue)}`}
                        sql={preview(bundle, ref)}
                        mode={mode}
                        busy={busy}
                        applying={applyingKey === changeKey(ref)}
                        armed={armed === changeKey(ref)}
                        onArmApprove={() =>
                          armOrRun(changeKey(ref), () => onApprove(ref))
                        }
                        onCancel={() => onCancel(ref)}
                      >
                        <UpdateVisual cells={row.cells} formatValue={formatValue} />
                      </ChangeCard>
                    );
                  })}
                </KindGroup>
              )}

              {bundle.deletes.length > 0 && (
                <KindGroup
                  kind="delete"
                  label={`Deletes · ${bundle.deletes.length}`}
                >
                  {bundle.deletes.map((row) => {
                    const ref: PendingChangeRef = {
                      kind: 'delete',
                      tableId: bundle.tableId,
                      rowId: String(row.primaryKeyValue),
                    };
                    const pk = primaryKeyColumn(bundle.table);
                    return (
                      <ChangeCard
                        key={changeKey(ref)}
                        kind="delete"
                        title={`${pk} = ${formatCellValue(row.primaryKeyValue)}`}
                        sql={preview(bundle, ref)}
                        mode={mode}
                        busy={busy}
                        applying={applyingKey === changeKey(ref)}
                        armed={armed === changeKey(ref)}
                        onArmApprove={() =>
                          armOrRun(changeKey(ref), () => onApprove(ref))
                        }
                        onCancel={() => onCancel(ref)}
                      >
                        <DeleteVisual
                          data={row.rowData}
                          fallbackPk={pk}
                          fallbackValue={row.primaryKeyValue}
                          formatValue={formatValue}
                        />
                      </ChangeCard>
                    );
                  })}
                </KindGroup>
              )}

              {bundle.tableAction ? (
                <TableActionCard
                  tableId={bundle.tableId}
                  action={bundle.tableAction}
                  sql={preview(bundle, {
                    kind: bundle.tableAction,
                    tableId: bundle.tableId,
                  })}
                  mode={mode}
                  busy={busy}
                  applyingKey={applyingKey}
                  armed={armed}
                  onArmApprove={armOrRun}
                  onApprove={onApprove}
                  onCancel={onCancel}
                />
              ) : null}
            </section>
          ))}
        </div>

        {total > 0 && (
          <footer className="px-4 py-3 border-t border-border bg-background/60 flex items-center justify-between gap-2 shrink-0">
            {mode === 'query' ? (
              <button
                type="button"
                onClick={handleCopy}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-muted hover:bg-accent text-foreground text-xs font-mono border border-border transition-colors"
              >
                {copied ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copied ? 'Copied' : 'Copy SQL'}</span>
              </button>
            ) : (
              <span className="text-[10px] text-muted-foreground font-mono">
                Confirm once more to apply
              </span>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busy}
                autoFocus={initialArmed === 'cancel-all'}
                onClick={() => armOrRun('cancel-all', onCancelAll)}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors disabled:opacity-50 ${
                  armed === 'cancel-all'
                    ? 'bg-rose-600/20 text-rose-300 border-rose-500/40'
                    : 'bg-background hover:bg-accent text-foreground border-border'
                }`}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{armed === 'cancel-all' ? 'Confirm discard' : 'Cancel all'}</span>
              </button>
              <button
                type="button"
                disabled={busy}
                autoFocus={initialArmed === 'approve-all'}
                onClick={() => armOrRun('approve-all', onApproveAll)}
                className={`pressable flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold shadow-md transition-colors disabled:opacity-50 ${
                  armed === 'approve-all'
                    ? 'bg-amber-400 text-amber-950'
                    : 'bg-amber-500 hover:bg-amber-400 text-amber-950'
                }`}
              >
                <Check className="w-3.5 h-3.5" />
                <span>
                  {applyingAll
                    ? 'Applying…'
                    : armed === 'approve-all'
                      ? `Confirm ${total}`
                      : `Approve all (${total})`}
                </span>
              </button>
            </div>
          </footer>
        )}
      </DrawerPanel>
    </Drawer>
  );
};

export const PendingChangesDrawer: React.FC<PendingChangesDrawerProps> = (props) => (
  <OverlayPresence isOpen={props.isOpen}>
    <PendingChangesDrawerBody {...props} />
  </OverlayPresence>
);

function ModeButton({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-semibold uppercase tracking-wide transition-colors ${
        active
          ? 'bg-card text-foreground shadow-sm'
          : 'text-muted-foreground hover:text-foreground'
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

function TableActionCard({
  tableId,
  action,
  sql,
  mode,
  busy,
  applyingKey,
  armed,
  onArmApprove,
  onApprove,
  onCancel,
}: {
  tableId: string;
  action: 'truncate' | 'drop';
  sql: string;
  mode: ReviewMode;
  busy: boolean;
  applyingKey: string | null;
  armed: string | null;
  onArmApprove: (key: string, action: () => void) => void;
  onApprove: (ref: PendingChangeRef) => void;
  onCancel: (ref: PendingChangeRef) => void;
}) {
  const ref: PendingChangeRef = { kind: action, tableId };
  const key = changeKey(ref);
  return (
    <KindGroup kind={action} label={action === 'drop' ? 'Drop table' : 'Empty table'}>
      <ChangeCard
        kind={action}
        title={action === 'drop' ? 'Delete table' : 'Empty table'}
        sql={sql}
        mode={mode}
        busy={busy}
        applying={applyingKey === key}
        armed={armed === key}
        onArmApprove={() => onArmApprove(key, () => onApprove(ref))}
        onCancel={() => onCancel(ref)}
      >
        <p className="text-[11px] text-rose-200/90">
          {action === 'drop'
            ? 'Permanently drop the table and all of its data.'
            : 'Remove all rows. The table structure is kept.'}
        </p>
      </ChangeCard>
    </KindGroup>
  );
}

function KindGroup({
  kind,
  label,
  children,
}: {
  kind: 'insert' | 'update' | 'delete' | 'truncate' | 'drop';
  label: string;
  children: React.ReactNode;
}) {
  const tone =
    kind === 'insert'
      ? 'text-emerald-400'
      : kind === 'delete' || kind === 'truncate' || kind === 'drop'
        ? 'text-rose-400'
        : 'text-amber-400';
  const Icon =
    kind === 'insert'
      ? Plus
      : kind === 'delete' || kind === 'drop'
        ? Trash2
        : kind === 'truncate'
          ? Eraser
          : Pencil;
  return (
    <div className="space-y-1.5">
      <div className={`flex items-center gap-1 px-1 text-[10px] font-bold uppercase tracking-wider font-mono ${tone}`}>
        <Icon className="w-3 h-3" />
        {label}
      </div>
      {children}
    </div>
  );
}

function ChangeCard({
  kind,
  badge: badgeLabel,
  title,
  sql,
  mode,
  busy,
  applying,
  armed,
  onArmApprove,
  onCancel,
  children,
}: {
  kind: 'insert' | 'update' | 'delete' | 'truncate' | 'drop';
  /** Badge text when it differs from `kind`. */
  badge?: string;
  title: string;
  sql: string;
  mode: ReviewMode;
  busy: boolean;
  applying: boolean;
  armed: boolean;
  onArmApprove: () => void;
  onCancel: () => void;
  children: React.ReactNode;
}) {
  const destructive = kind === 'delete' || kind === 'truncate' || kind === 'drop';
  const ring =
    kind === 'insert'
      ? 'border-emerald-500/30'
      : destructive
        ? 'border-rose-500/30'
        : 'border-amber-500/30';
  const badge =
    kind === 'insert'
      ? 'bg-emerald-500/15 text-emerald-300'
      : destructive
        ? 'bg-rose-500/15 text-rose-300'
        : 'bg-amber-500/15 text-amber-300';

  return (
    <article className={`rounded-xl border bg-background ${ring} overflow-hidden`}>
      <div className="px-3 py-2 flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-1.5">
          <div className="flex items-center gap-1.5">
            <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider ${badge}`}>
              {badgeLabel ?? kind}
            </span>
            <span className="text-[11px] font-mono text-foreground truncate">{title}</span>
          </div>
          {mode === 'visual' ? (
            <div className="select-text">{children}</div>
          ) : (
            <pre className="select-text text-[11px] font-mono text-foreground/90 whitespace-pre-wrap break-all leading-relaxed">
              {sql}
            </pre>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {sql && <CopyButton text={sql} label="Copy SQL" className="p-1.5" />}
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            title="Discard this change"
            className="p-1.5 rounded-lg hover:bg-accent text-muted-foreground hover:text-rose-300 transition-colors disabled:opacity-50"
          >
            <X className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onArmApprove}
            title={armed ? 'Click again to apply' : 'Approve this change'}
            className={`px-2 py-1 rounded-lg text-[10px] font-bold transition-colors disabled:opacity-50 ${
              armed
                ? 'bg-amber-400 text-amber-950'
                : 'bg-amber-500/20 text-amber-300 hover:bg-amber-500/30 border border-amber-500/30'
            }`}
          >
            {applying ? '…' : armed ? 'Confirm' : 'Approve'}
          </button>
        </div>
      </div>
    </article>
  );
}

function InsertVisual({
  data,
  formatValue,
}: {
  data: Record<string, unknown>;
  formatValue: (value: unknown) => string;
}) {
  const entries = Object.entries(data);
  if (entries.length === 0) {
    return <p className="text-[11px] text-muted-foreground italic">Empty row</p>;
  }
  return (
    <div className="space-y-0.5">
      {entries.map(([column, value]) => (
        <div key={column} className="flex items-baseline gap-2 font-mono text-[11px]">
          <span className="text-muted-foreground w-24 truncate shrink-0">{column}</span>
          <span className="text-emerald-300 break-all">{formatValue(value)}</span>
        </div>
      ))}
    </div>
  );
}

function UpdateVisual({
  cells,
  formatValue,
}: {
  cells: TablePendingBundle['updateRows'][number]['cells'];
  formatValue: (value: unknown) => string;
}) {
  return (
    <div className="space-y-0.5">
      {cells.map((cell) => (
        <div key={cell.columnName} className="flex items-baseline gap-2 font-mono text-[11px]">
          <span className="text-muted-foreground w-24 truncate shrink-0">{cell.columnName}</span>
          <span className="text-muted-foreground/80 line-through break-all">
            {formatValue(cell.oldValue)}
          </span>
          <ArrowRight className="w-3 h-3 text-amber-400 shrink-0" />
          <span className="text-amber-200 break-all">{formatValue(cell.newValue)}</span>
        </div>
      ))}
    </div>
  );
}

function DeleteVisual({
  data,
  fallbackPk,
  fallbackValue,
  formatValue,
}: {
  data: Record<string, unknown>;
  fallbackPk: string;
  fallbackValue: unknown;
  formatValue: (value: unknown) => string;
}) {
  const entries = Object.entries(data);
  const rows = entries.length > 0 ? entries : [[fallbackPk, fallbackValue] as const];
  return (
    <div className="space-y-0.5">
      {rows.map(([column, value]) => (
        <div key={column} className="flex items-baseline gap-2 font-mono text-[11px]">
          <span className="text-muted-foreground w-24 truncate shrink-0">{column}</span>
          <span className="text-rose-300/90 line-through break-all">
            {formatValue(value)}
          </span>
        </div>
      ))}
    </div>
  );
}

const OBJECT_LABEL: Record<StagedSchemaChange['objectKind'], string> = {
  column: 'Column',
  index: 'Index',
  table: 'Table',
  view: 'View',
  function: 'Function',
  procedure: 'Procedure',
};

function SchemaChangeVisual({ change }: { change: StagedSchemaChange }) {
  return (
    <div className="space-y-1">
      <div className="flex items-baseline gap-2 font-mono text-[11px]">
        <span className="text-muted-foreground w-24 truncate shrink-0">
          {change.document?.kind === 'setValidator' ? 'Validation' : OBJECT_LABEL[change.objectKind]}
        </span>
        <span className="text-foreground break-all">
          {change.parent ? `${change.parent} · ` : `${change.schema}.`}
          {change.name}
        </span>
      </div>
      {!change.transactional && (
        <p className="text-[10px] text-muted-foreground font-mono">
          Runs outside a transaction, after the other changes.
        </p>
      )}
      {change.warnings.map((warning) => (
        <p key={warning} className="flex items-start gap-1.5 text-[10px] text-amber-300 font-mono">
          <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
          <span>{warning}</span>
        </p>
      ))}
    </div>
  );
}
