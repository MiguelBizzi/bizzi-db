import React, { useEffect, useMemo, useState } from 'react';
import { OverlayPresence } from '../ui/OverlayPresence';
import { Drawer, DrawerPanel } from '../ui/Drawer';
import { CopyButton } from '../ui/CopyButton';
import type { AppliedSummary } from "../../lib/statementOutcome";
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
  FileInput,
  Layers,
  AlertTriangle,
} from 'lucide-react';
import type { DatabaseDialect, Environment, PendingImport, PendingModifications, TableSchema } from '../../types';
import { useI18n, type T } from '../../i18n';
import { dialectModule, engineMeta } from '@db/database';
import { cutText, sampleCell } from '../../lib/import/previewRows';
import { PreviewValue } from '../Import/ImportPreview';
import { COLUMN_WIDTH, useColumnWindow } from '../Import/useColumnWindow';
import { EnvironmentBadge } from '../ui/EnvironmentBadge';
import {
  PendingChangeRef,
  TablePendingBundle,
  armedKeyForConfirm,
  changeKey,
  countPendingChanges,
  flattenPending,
  formatCellValue,
  pendingSummary,
  previewForAll,
  previewForChange,
  sentUpdateRows,
  tableActionCopy,
  type PendingChangeKind,
  type PendingConfirm,
} from '../../lib/pendingChanges';
import { emptyOutlivesImport } from '../../lib/pendingImport';
import { rowKeyEntries, rowKeyLabel, rowKeyText } from '../../lib/rowKey';
import {
  applyAllScripts,
  schemaChangeScript,
  type StagedSchemaChange,
} from '../../lib/schemaQueue';

const DOUBLE_CLICK_MS = 500;

type ReviewMode = 'visual' | 'query';

interface PendingChangesDrawerProps {
  isOpen: boolean;
  pendingByTable: Record<string, PendingModifications>;
  schemaChanges: StagedSchemaChange[];
  tables: TableSchema[];
  dialect?: DatabaseDialect;
  environment?: Environment;
  applyingKey: string | null;
  applyingAll: boolean;
  statusMessage: AppliedSummary | null;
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
  environment,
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
  const { t, format } = useI18n();
  const [mode, setMode] = useState<ReviewMode>('visual');
  const [copied, setCopied] = useState(false);
  // The body mounts afresh on every opening (OverlayPresence), so this reads the request once.
  const [initialArmed] = useState(() => armedKeyForConfirm(initialConfirm));
  const [armed, setArmed] = useState<string | null>(initialArmed);
  const [openedAt] = useState(() => performance.now());

  const bundles = useMemo(
    () => flattenPending(pendingByTable, tables, dialect ? dialectModule(dialect)?.defaultSchema : undefined),
    [pendingByTable, tables, dialect]
  );
  const total = countPendingChanges(pendingByTable) + schemaChanges.length;
  const transactionalDdl = dialect ? dialectModule(dialect)?.capabilities.transactionalDdl !== false : true;
  const allSql = useMemo(() => {
    if (scriptPreview) return scriptPreview(bundles);
    if (!dialect) return '';
    return applyAllScripts(previewForAll(bundles, dialect), schemaChanges, {
      transactionalDdl,
      dialect,
    }).join('\n\n');
  }, [bundles, schemaChanges, dialect, transactionalDdl, scriptPreview]);
  const preview = (bundle: TablePendingBundle, ref: PendingChangeRef): string =>
    (changePreview ? changePreview(bundle, ref) : dialect && previewForChange(bundle, ref, dialect)) || '';
  const hasImport = bundles.some((bundle) => bundle.imports.length > 0);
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
    <Drawer
      onScrimClick={() => {
        // The second click of a double click that staged an import lands here, and must not close this.
        if (performance.now() - openedAt > DOUBLE_CLICK_MS) onClose();
      }}
    >
      <DrawerPanel className="fixed inset-y-0 right-0 z-50 w-full max-w-xl bg-popover border-l border-border shadow-2xl flex flex-col font-sans select-none text-popover-foreground">
        <header className="px-4 py-3 border-b border-border bg-background/60 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <ListChecks className="w-4 h-4 text-amber-400 shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-2 font-label text-xs font-bold text-foreground">
                {t('common.terms.pendingChanges')}
                {environment === 'production' && <EnvironmentBadge environment={environment} />}
              </div>
              <div className="text-[0.625rem] text-muted-foreground font-mono">
                {pendingSummary(total, t)}
              </div>
              {!transactionalDdl && schemaChanges.length > 0 && (
                <p className="text-[0.625rem] text-amber-400 mt-1">
                  {t('pending.schemaCommitNotice')}
                </p>
              )}
              {dialect && emptyOutlivesImport(bundles, dialect) && (
                <p className="text-[0.625rem] text-amber-400 mt-1">{t('pending.emptyCommitNotice')}</p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center rounded-lg border border-border bg-muted p-0.5">
              <ModeButton
                active={mode === 'visual'}
                onClick={() => setMode('visual')}
                icon={<Columns3 className="w-3 h-3" />}
                label={t('pending.modeVisual')}
              />
              <ModeButton
                active={mode === 'query'}
                onClick={() => setMode('query')}
                icon={<Code className="w-3 h-3" />}
                label={t('pending.modeQuery')}
              />
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-lg hover:bg-accent text-muted-foreground hover:text-foreground"
              aria-label={t('pending.close')}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {errorMessage && (
          <ErrorNotice
            message={errorMessage}
            className="px-4 py-2 text-[0.6875rem] font-label border-b bg-rose-500/10 text-rose-300 border-rose-500/20"
          />
        )}
        {!errorMessage && statusMessage && (
          <div
            className={`px-4 py-2 text-[0.6875rem] font-label border-b select-text ${
              statusMessage.tone === 'warning'
                ? 'bg-amber-500/10 text-amber-300 border-amber-500/20'
                : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20'
            }`}
          >
            {statusMessage.message}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-3 space-y-3">
          {total === 0 && (
            <div className="h-full min-h-64 flex flex-col items-center justify-center text-center px-8 gap-2">
              <ListChecks className="w-8 h-8 text-muted-foreground/50" />
              <p className="text-sm text-foreground font-medium">{t('pending.emptyTitle')}</p>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {t('pending.emptyBody')}
              </p>
            </div>
          )}

          {mode === 'query' && total > 0 && (
            <div className="p-3 rounded-xl bg-background border border-amber-500/20 space-y-1.5">
              <div className="flex items-center justify-between text-[0.625rem] font-bold uppercase tracking-wider text-amber-400">
                <span>{t(hasImport ? 'pending.scriptPreview' : 'pending.fullScript')}</span>
                <CopyButton
                  text={allSql}
                  label={t(hasImport ? 'pending.copyPreview' : 'pending.copyScript')}
                  className="-my-1 -mr-1"
                />
              </div>
              {hasImport && (
                <p className="text-[0.625rem] text-muted-foreground font-label">{t('pending.previewNote')}</p>
              )}
              <pre className="select-text text-data-sm font-mono text-foreground/90 whitespace-pre-wrap break-all leading-relaxed">
                {allSql}
              </pre>
            </div>
          )}

          {schemaChanges.length > 0 && (
            <section className="space-y-2">
              <div className="flex items-center gap-1.5 px-1 text-[0.625rem] uppercase tracking-wider font-bold text-muted-foreground font-label">
                <Layers className="w-3 h-3" />
                <span>{t('pending.schemaChanges', { count: String(schemaChanges.length) })}</span>
              </div>
              {schemaChanges.map((change) => {
                const key = `schema:${change.key}`;
                const kind =
                  change.action === 'drop' ? 'drop' : change.action === 'add' ? 'insert' : 'update';
                return (
                  <ChangeCard
                    key={key}
                    kind={kind}
                    badge={t(`pending.badge.${change.action}`)}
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
              <div className="flex items-center gap-1.5 px-1 text-[0.625rem] uppercase tracking-wider font-bold text-muted-foreground font-mono">
                <Table2 className="w-3 h-3" />
                <span className="truncate">
                  {bundle.schema}.{bundle.tableName}
                </span>
              </div>

              {bundle.inserts.length > 0 && (
                <KindGroup
                  kind="insert"
                  label={t('pending.groups.inserts', { count: String(bundle.inserts.length) })}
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
                        title={t('pending.newRow')}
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

              {sentUpdateRows(bundle).length > 0 && (
                <KindGroup
                  kind="update"
                  label={t('pending.groups.updates', { count: String(sentUpdateRows(bundle).length) })}
                >
                  {sentUpdateRows(bundle).map((row) => {
                    const ref: PendingChangeRef = {
                      kind: 'update',
                      tableId: bundle.tableId,
                      rowId: row.rowId,
                    };
                    return (
                      <ChangeCard
                        key={changeKey(ref)}
                        kind="update"
                        title={<span className="font-mono">{rowKeyLabel(bundle.table, row.primaryKeyValue, formatCellValue)}</span>}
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
                  label={t('pending.groups.deletes', { count: String(bundle.deletes.length) })}
                >
                  {bundle.deletes.map((row) => {
                    const ref: PendingChangeRef = {
                      kind: 'delete',
                      tableId: bundle.tableId,
                      rowId: rowKeyText(row.primaryKeyValue),
                    };
                    return (
                      <ChangeCard
                        key={changeKey(ref)}
                        kind="delete"
                        title={<span className="font-mono">{rowKeyLabel(bundle.table, row.primaryKeyValue, formatCellValue)}</span>}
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
                          rowKey={rowKeyEntries(bundle.table, row.primaryKeyValue) ?? []}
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
                  nouns={dialect ? engineMeta(dialect)?.nouns : undefined}
                />
              ) : null}

              {bundle.imports.length > 0 && (
                <KindGroup
                  kind="import"
                  label={t('pending.groups.imports', { count: String(bundle.imports.length) })}
                >
                  {bundle.imports.map((item) => {
                    const ref: PendingChangeRef = {
                      kind: 'import',
                      tableId: bundle.tableId,
                      importId: item.id,
                    };
                    return (
                      <ChangeCard
                        key={changeKey(ref)}
                        kind="import"
                        title={t('pending.importTitle', {
                          count: item.rowCount,
                          amount: format.number(item.rowCount),
                          file: item.fileName,
                        })}
                        sql={preview(bundle, ref)}
                        copyLabel={t('pending.copyPreview')}
                        approveBlocked={
                          bundle.tableAction === 'truncate' ? t('pending.approveAllToEmpty') : undefined
                        }
                        mode={mode}
                        busy={busy}
                        applying={applyingKey === changeKey(ref)}
                        armed={armed === changeKey(ref)}
                        onArmApprove={() =>
                          armOrRun(changeKey(ref), () => onApprove(ref))
                        }
                        onCancel={() => onCancel(ref)}
                      >
                        <ImportVisual item={item} />
                      </ChangeCard>
                    );
                  })}
                </KindGroup>
              )}
            </section>
          ))}
        </div>

        {total > 0 && (
          <footer className="px-4 py-3 border-t border-border bg-background/60 flex items-center justify-between gap-2 shrink-0">
            {mode === 'query' ? (
              <button
                type="button"
                onClick={handleCopy}
                title={hasImport ? t('pending.copyPreview') : undefined}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-muted hover:bg-accent text-foreground text-xs font-label border border-border transition-colors"
              >
                {copied ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copied ? t('ui.copy.copied') : t('pending.copySql')}</span>
              </button>
            ) : (
              <span className="text-[0.625rem] text-muted-foreground font-label">
                {t('pending.confirmOnce')}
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
                <span>{armed === 'cancel-all' ? t('pending.confirmDiscard') : t('pending.cancelAll')}</span>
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
                    ? t('pending.applying')
                    : armed === 'approve-all'
                      ? t('pending.confirmCount', { count: String(total) })
                      : t('pending.approveAll', { count: String(total) })}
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
      className={`flex items-center gap-1 px-2 py-1 rounded-md text-[0.625rem] font-semibold uppercase tracking-wide transition-colors ${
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
  nouns,
}: {
  tableId: string;
  action: 'truncate' | 'drop';
  nouns?: { container: string; records: string };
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
  const { t } = useI18n();
  const copy = tableActionCopy(action, nouns, t);
  return (
    <KindGroup kind={action} label={copy.group}>
      <ChangeCard
        kind={action}
        title={copy.title}
        sql={sql}
        mode={mode}
        busy={busy}
        applying={applyingKey === key}
        armed={armed === key}
        onArmApprove={() => onArmApprove(key, () => onApprove(ref))}
        onCancel={() => onCancel(ref)}
      >
        <p className="text-[0.6875rem] text-rose-200/90">{copy.detail}</p>
      </ChangeCard>
    </KindGroup>
  );
}

function KindGroup({
  kind,
  label,
  children,
}: {
  kind: PendingChangeKind;
  label: string;
  children: React.ReactNode;
}) {
  const tone =
    kind === 'insert' || kind === 'import'
      ? 'text-emerald-400'
      : kind === 'delete' || kind === 'truncate' || kind === 'drop'
        ? 'text-rose-400'
        : 'text-amber-400';
  const Icon =
    kind === 'insert'
      ? Plus
      : kind === 'import'
        ? FileInput
        : kind === 'delete' || kind === 'drop'
          ? Trash2
          : kind === 'truncate'
            ? Eraser
            : Pencil;
  return (
    <div className="space-y-1.5">
      <div className={`flex items-center gap-1 px-1 text-[0.625rem] font-bold uppercase tracking-wider font-label ${tone}`}>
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
  copyLabel,
  approveBlocked,
  mode,
  busy,
  applying,
  armed,
  onArmApprove,
  onCancel,
  children,
}: {
  kind: PendingChangeKind;
  /** Badge text when it differs from `kind`. */
  badge?: string;
  title: React.ReactNode;
  sql: string;
  copyLabel?: string;
  /** Why this change cannot be approved on its own. */
  approveBlocked?: string;
  mode: ReviewMode;
  busy: boolean;
  applying: boolean;
  armed: boolean;
  onArmApprove: () => void;
  onCancel: () => void;
  children: React.ReactNode;
}) {
  const { t } = useI18n();
  const destructive = kind === 'delete' || kind === 'truncate' || kind === 'drop';
  const adds = kind === 'insert' || kind === 'import';
  const ring = adds
    ? 'border-emerald-500/30'
    : destructive
      ? 'border-rose-500/30'
      : 'border-amber-500/30';
  const badge = adds
    ? 'bg-emerald-500/15 text-emerald-300'
    : destructive
      ? 'bg-rose-500/15 text-rose-300'
      : 'bg-amber-500/15 text-amber-300';

  return (
    <article className={`rounded-xl border bg-background ${ring} overflow-hidden`}>
      <div className="px-3 py-2 flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-1.5">
          <div className="flex items-center gap-1.5">
            <span className={`px-1.5 py-0.5 rounded text-[0.5625rem] font-bold uppercase tracking-wider ${badge}`}>
              {badgeLabel ?? t(`pending.badge.${kind}`)}
            </span>
            <span className="text-[0.6875rem] font-label text-foreground truncate">{title}</span>
          </div>
          {mode === 'visual' ? (
            <div className="select-text">{children}</div>
          ) : (
            <pre className="select-text text-data-sm font-mono text-foreground/90 whitespace-pre-wrap break-all leading-relaxed">
              {sql}
            </pre>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {sql && <CopyButton text={sql} label={copyLabel ?? t('pending.copySql')} className="p-1.5" />}
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            title={t('pending.discardTitle')}
            className="p-1.5 rounded-lg hover:bg-accent text-muted-foreground hover:text-rose-300 transition-colors disabled:opacity-50"
          >
            <X className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={busy || approveBlocked !== undefined}
            onClick={onArmApprove}
            title={approveBlocked ?? (armed ? t('pending.clickAgain') : t('pending.approveTitle'))}
            className={`px-2 py-1 rounded-lg text-[0.625rem] font-bold transition-colors disabled:opacity-50 ${
              armed
                ? 'bg-amber-400 text-amber-950'
                : 'bg-amber-500/20 text-amber-300 hover:bg-amber-500/30 border border-amber-500/30'
            }`}
          >
            {applying ? '…' : armed ? t('pending.confirm') : t('pending.approve')}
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
  const { t } = useI18n();
  const entries = Object.entries(data);
  if (entries.length === 0) {
    return <p className="text-[0.6875rem] text-muted-foreground italic">{t('pending.emptyRow')}</p>;
  }
  return (
    <div className="space-y-0.5">
      {entries.map(([column, value]) => (
        <div key={column} className="flex items-baseline gap-2 font-mono text-data-sm">
          <span className="text-muted-foreground w-[calc(var(--text-data)*8)] truncate shrink-0">{column}</span>
          <span className="text-emerald-300 break-all">{formatValue(value)}</span>
        </div>
      ))}
    </div>
  );
}

function ImportVisual({ item }: { item: PendingImport }) {
  const { start, end, onScroll, windowed, before, after } = useColumnWindow(item.columns.length);
  // The sampled documents were inserted before the import failed.
  if (item.sample.length === 0) return null;
  const columns = item.columns.slice(start, end);
  const width = windowed ? COLUMN_WIDTH : undefined;
  return (
    <div className="overflow-x-auto" onScroll={onScroll}>
      <table className="font-mono text-data-sm">
        <thead>
          <tr>
            {before}
            {columns.map((column) => (
              <th
                key={column}
                style={width}
                className="pr-3 text-left font-normal text-muted-foreground whitespace-nowrap truncate"
              >
                {cutText(column)}
              </th>
            ))}
            {after}
          </tr>
        </thead>
        <tbody>
          {item.sample.map((row, index) => (
            <tr key={index}>
              {before}
              {columns.map((column) => (
                <td key={column} style={width} className="pr-3 max-w-80 text-emerald-300 whitespace-nowrap truncate">
                  <PreviewValue cell={sampleCell(row, column)} />
                </td>
              ))}
              {after}
            </tr>
          ))}
        </tbody>
      </table>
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
        <div key={cell.columnName} className="flex items-baseline gap-2 font-mono text-data-sm">
          <span className="text-muted-foreground w-[calc(var(--text-data)*8)] truncate shrink-0">{cell.columnName}</span>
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
  rowKey,
  formatValue,
}: {
  data: Record<string, unknown>;
  /** Shown when the row itself was not loaded. */
  rowKey: [string, unknown][];
  formatValue: (value: unknown) => string;
}) {
  const entries = Object.entries(data);
  const rows = entries.length > 0 ? entries : rowKey;
  return (
    <div className="space-y-0.5">
      {rows.map(([column, value]) => (
        <div key={column} className="flex items-baseline gap-2 font-mono text-data-sm">
          <span className="text-muted-foreground w-[calc(var(--text-data)*8)] truncate shrink-0">{column}</span>
          <span className="text-rose-300/90 line-through break-all">
            {formatValue(value)}
          </span>
        </div>
      ))}
    </div>
  );
}

const OBJECT_LABEL_KEYS = {
  column: 'common.terms.column',
  index: 'common.terms.index',
  table: 'common.terms.table',
  view: 'common.terms.view',
  function: 'pending.objects.function',
  procedure: 'pending.objects.procedure',
  rowSecurity: 'pending.objects.rowSecurity',
  policy: 'pending.objects.policy',
  publication: 'pending.objects.publication',
  user: 'pending.objects.user',
  bucket: 'pending.objects.bucket',
  extension: 'pending.objects.extension',
  role: 'pending.objects.role',
  job: 'pending.objects.job',
} as const satisfies Record<StagedSchemaChange['objectKind'], Parameters<T>[0]>;

function SchemaChangeVisual({ change }: { change: StagedSchemaChange }) {
  const { t } = useI18n();
  return (
    <div className="space-y-1">
      <div className="flex items-baseline gap-2 font-mono text-[0.6875rem]">
        <span className="text-muted-foreground w-24 truncate shrink-0 font-label">
          {change.document?.kind === 'setValidator'
            ? t('pending.objects.validation')
            : t(OBJECT_LABEL_KEYS[change.objectKind])}
        </span>
        <span className="text-foreground break-all">
          {change.parent ? `${change.parent} · ` : change.schema && `${change.schema}.`}
          {change.name}
        </span>
      </div>
      {!change.transactional && (
        <p className="text-[0.625rem] text-muted-foreground font-label">
          {t('pending.runsOutside')}
        </p>
      )}
      {change.warnings.map((warning) => (
        <p key={warning} className="flex items-start gap-1.5 text-[0.625rem] text-amber-300 font-label">
          <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
          <span>{warning}</span>
        </p>
      ))}
    </div>
  );
}
