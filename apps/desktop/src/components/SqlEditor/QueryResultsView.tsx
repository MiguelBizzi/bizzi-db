import React, { useMemo, useState, type RefObject } from 'react';
import { motion } from 'motion/react';
import { fade } from '../../lib/motion';
import {
  DatabaseDialect,
  FilterClause,
  PendingModifications,
  QueryExecutionResult,
  TableSchema,
} from '../../types';
import { ExplainPlanView } from './ExplainPlanView';
import { QueryErrorCard } from './QueryErrorCard';
import { StatementOutcomePanel } from './StatementOutcomePanel';
import { Lock, Table, Network } from 'lucide-react';
import { DataExportMenu } from '../DataExport/DataExportMenu';
import { inferQualifiedTable } from '../../lib/dataExport';
import { resultTabLabel, statementOutcome } from '../../lib/statementOutcome';
import { analyzeQueryResult, resultColumnKeys, resultColumnNames } from '../../lib/queryResultTable';
import { hasUnloadedRows } from '../../lib/queryPaging';
import { shortcutLabel } from '../../lib/commands/shortcutLabel';
import { emptyPending } from '../../lib/pendingChanges';
import { TableDataGrid } from '../TableView/TableDataGrid';
import type { FkLookupFn } from '../TableView/ForeignKeySheet';
import { useI18n } from '../../i18n';

const SKELETON_ROWS = 8;
const SKELETON_COLS = 5;
const SKELETON_WIDTHS = ['w-[38%]', 'w-[55%]', 'w-[46%]', 'w-[62%]', 'w-[42%]', 'w-[70%]'];

/** Hooks the result grid into the app's pending-changes pipeline. */
export interface QueryGridActions {
  tables: TableSchema[];
  getPending: (tableId: string) => PendingModifications;
  onUpdateCell: (
    tableId: string,
    primaryKeyValue: unknown,
    columnName: string,
    oldValue: unknown,
    newValue: unknown
  ) => void;
  onDeleteRows: (
    table: TableSchema,
    primaryKeyValues: unknown[],
    rows: Record<string, unknown>[]
  ) => void;
  onInsertRow: (table: TableSchema, sql: string) => Promise<{ error?: string }>;
  onLookup: FkLookupFn;
  onOpenTable: (table: TableSchema, filter?: FilterClause) => void;
  /** Loads one page of the result's query and swaps its rows in; refreshes when the page is unchanged. */
  onLoadPage: (result: QueryExecutionResult, limit: number, offset: number) => Promise<void>;
  /** Runs the result's query without paging, for Copy and Export. */
  onFetchAll: (result: QueryExecutionResult) => Promise<Record<string, unknown>[]>;
}

interface QueryResultsViewProps {
  dialect: DatabaseDialect;
  results: QueryExecutionResult[];
  isLoading?: boolean;
  activeIndex: number;
  failureNote?: string;
  onActiveIndexChange: (index: number) => void;
  grid: QueryGridActions;
  /** Receives the shown result's default CSV export, for the menu bar's Export command. */
  exportTriggerRef?: RefObject<(() => void) | null>;
}

export const QueryResultsView: React.FC<QueryResultsViewProps> = ({
  dialect,
  results,
  isLoading = false,
  activeIndex,
  failureNote,
  onActiveIndexChange,
  grid,
  exportTriggerRef,
}) => {
  const { t } = useI18n();
  const setActiveIndex = onActiveIndexChange;
  const result = results[Math.min(activeIndex, Math.max(results.length - 1, 0))];

  if (isLoading && results.length === 0) {
    return (
      <motion.div
        key="loading"
        variants={fade}
        initial="initial"
        animate="animate"
        className="flex-1 flex flex-col bg-background overflow-hidden h-full min-h-0"
      >
        <ResultsToolbar dialect={dialect} disabled rows={0} />
        <ResultsSkeleton />
      </motion.div>
    );
  }

  if (results.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-muted-foreground bg-background font-label text-xs h-full">
        <Table className="w-8 h-8 mb-2 opacity-40 text-primary" />
        <p>{t('editor.results.empty', { shortcut: shortcutLabel('query.run') })}</p>
      </div>
    );
  }

  return (
    <div
      className={`flex-1 flex flex-col bg-background overflow-hidden h-full min-h-0 ${
        isLoading ? 'pointer-events-none' : ''
      }`}
    >
      {results.length > 1 && (
        <div className="flex items-center gap-1 px-2 py-1.5 bg-card border-b border-border overflow-x-auto shrink-0">
          {results.map((item, index) => (
            <button
              key={item.id}
              type="button"
              title={item.query}
              disabled={isLoading}
              onClick={() => setActiveIndex(index)}
              className={`px-2.5 py-1 rounded-lg text-[0.6875rem] font-label whitespace-nowrap transition-colors disabled:opacity-50 ${
                index === activeIndex
                  ? 'bg-primary/20 text-primary border border-primary/30 font-semibold'
                  : 'text-muted-foreground hover:text-foreground border border-transparent'
              }`}
            >
              {resultTabLabel(item, t)}
            </button>
          ))}
        </div>
      )}
      {result ? (
        <SingleResultView
          key={result.id}
          dialect={dialect}
          result={result}
          isLoading={isLoading}
          failureNote={failureNote}
          grid={grid}
          exportTriggerRef={exportTriggerRef}
        />
      ) : null}
    </div>
  );
};

function ResultsToolbar({
  dialect,
  disabled,
  rows,
  result,
  activeSubTab,
  onSubTab,
  loadAllRows,
  exportTriggerRef,
}: {
  dialect: DatabaseDialect;
  disabled: boolean;
  rows: number;
  result?: QueryExecutionResult;
  activeSubTab?: 'grid' | 'explain';
  onSubTab?: (tab: 'grid' | 'explain') => void;
  loadAllRows?: () => Promise<Record<string, unknown>[]>;
  exportTriggerRef?: RefObject<(() => void) | null>;
}) {
  const { t } = useI18n();
  const sqlTarget = inferQualifiedTable(result?.query);
  return (
    // Sits above the grid's sticky headers (z-20) so its menus are never covered.
    <div className="relative z-30 px-4 py-2 bg-card border-b border-border flex flex-wrap items-center justify-between gap-x-3 gap-y-2 shrink-0">
      <ResultSubTabs
        disabled={disabled}
        rows={rows}
        result={result}
        activeSubTab={activeSubTab}
        onSubTab={onSubTab}
      />

      <div className="flex items-center gap-3">
        {result && !disabled && <ExecutionSummary result={result} />}
        {disabled && (
          <div className="text-[0.6875rem] text-muted-foreground font-label">{t('editor.results.runningQuery')}</div>
        )}
        <DataExportMenu
          columns={result ? resultColumnKeys(result) : []}
          columnNames={result && resultColumnNames(result)}
          binaryColumns={result?.binaryColumns && new Set(result.binaryColumns)}
          rows={result?.rows || []}
          loadAllRows={loadAllRows}
          tableName={sqlTarget.table}
          schema={sqlTarget.schema}
          dialect={dialect}
          disabled={disabled}
          disabledReason={t('editor.results.unavailableWhileRunning')}
          exportTriggerRef={exportTriggerRef}
        />
      </div>
    </div>
  );
}

function ResultSubTabs({
  disabled,
  rows,
  result,
  activeSubTab,
  onSubTab,
}: {
  disabled: boolean;
  rows: number;
  result?: QueryExecutionResult;
  activeSubTab?: 'grid' | 'explain';
  onSubTab?: (tab: 'grid' | 'explain') => void;
}) {
  const { t } = useI18n();
  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        disabled={disabled}
        onClick={() => onSubTab?.('grid')}
        className={`pressable flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors disabled:opacity-50 ${
          (activeSubTab ?? 'grid') === 'grid'
            ? 'bg-primary/20 text-primary border border-primary/30'
            : 'text-muted-foreground hover:text-foreground'
        }`}
      >
        <Table className="w-3.5 h-3.5" />
        <span>{t('editor.results.grid', { rows: String(rows) })}</span>
      </button>

      {result?.explainPlan && (
        <button
          type="button"
          disabled={disabled}
          onClick={() => onSubTab?.('explain')}
          className={`pressable flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors disabled:opacity-50 ${
            activeSubTab === 'explain'
              ? 'bg-primary/20 text-primary border border-primary/30'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <Network className="w-3.5 h-3.5" />
          <span>{t('editor.results.explain')}</span>
        </button>
      )}
    </div>
  );
}

function ExecutionSummary({ result }: { result: QueryExecutionResult }) {
  const { t, rich } = useI18n();
  const outcome = useMemo(() => statementOutcome(result, t), [result, t]);
  return (
    <div className="text-[0.6875rem] text-muted-foreground font-mono whitespace-nowrap">
      {rich(
        'editor.results.executedIn',
        { time: (chunk) => <span className="text-emerald-400 font-bold">{chunk}</span> },
        { time: `${result.executionTimeMs}ms` }
      )}
      {` • ${outcome.message}`}
    </div>
  );
}

function ResultsSkeleton() {
  const { t } = useI18n();
  return (
    <div className="flex-1 overflow-hidden min-h-0" aria-busy="true" aria-label={t('editor.results.loading')}>
      <table className="w-full text-left border-collapse text-xs">
        <thead className="bg-card border-b border-border">
          <tr>
            {Array.from({ length: SKELETON_COLS }, (_, i) => (
              <th key={i} className="px-3 py-2 border-r border-border">
                <span className={`table-skeleton-bar inline-block h-3 ${SKELETON_WIDTHS[i]}`} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {Array.from({ length: SKELETON_ROWS }, (_, row) => (
            <tr key={row} aria-hidden>
              {Array.from({ length: SKELETON_COLS }, (_, col) => (
                <td key={col} className="px-3 py-2 border-r border-border">
                  <span
                    className={`table-skeleton-bar inline-block h-3 max-w-full ${
                      SKELETON_WIDTHS[(row + col) % SKELETON_WIDTHS.length]
                    }`}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SingleResultView({
  dialect,
  result,
  isLoading,
  failureNote,
  grid,
  exportTriggerRef,
}: {
  dialect: DatabaseDialect;
  result: QueryExecutionResult;
  isLoading: boolean;
  failureNote?: string;
  grid: QueryGridActions;
  exportTriggerRef?: RefObject<(() => void) | null>;
}) {
  const { t } = useI18n();
  const [activeSubTab, setActiveSubTab] = useState<'grid' | 'explain'>('grid');
  const analysis = useMemo(
    () => analyzeQueryResult(result, grid.tables, t),
    [result, grid.tables, t]
  );
  const outcome = useMemo(() => statementOutcome(result, t), [result, t]);

  if (result.error && !isLoading) {
    return (
      <motion.div
        key="error"
        variants={fade}
        initial="initial"
        animate="animate"
        className="p-4 bg-background flex-1 overflow-auto"
      >
        <QueryErrorCard result={result} />
        {failureNote && (
          <p className="mt-3 px-1 text-xs text-muted-foreground select-text">{failureNote}</p>
        )}
      </motion.div>
    );
  }

  if (!outcome.returnsRows && !result.explainPlan && !isLoading) {
    return <StatementOutcomePanel outcome={outcome} result={result} />;
  }

  const columns = resultColumnKeys(result);
  const rows = result.rows || [];
  const loadAllRows = hasUnloadedRows(result) ? () => grid.onFetchAll(result) : undefined;
  const showGrid =
    !isLoading && activeSubTab === 'grid' && (rows.length > 0 || analysis.editable);

  if (showGrid) {
    const { table, sourceTable, editable } = analysis;
    return (
      <div className="flex-1 flex flex-col bg-background overflow-hidden font-label text-xs select-none min-h-0">
        <motion.div
          key="rows"
          variants={fade}
          initial="initial"
          animate="animate"
          className="flex-1 flex flex-col min-h-0"
        >
          <TableDataGrid
            variant="query"
            dialect={dialect}
            table={table}
            rows={rows}
            readOnly={!editable}
            readOnlyReason={analysis.readOnlyReason}
            readOnlyColumns={analysis.readOnlyColumns}
            columnNames={analysis.columnNames}
            binaryColumns={result.binaryColumns}
            insertTable={sourceTable}
            pendingModifications={editable ? grid.getPending(table.id) : emptyPending()}
            tables={grid.tables}
            onUpdateCell={(pk, col, oldVal, newVal) =>
              grid.onUpdateCell(table.id, pk, col, oldVal, newVal)
            }
            onInsertRow={(sql) =>
              sourceTable
                ? grid.onInsertRow(sourceTable, sql)
                : Promise.resolve({ error: t('editor.results.readOnlyResult') })
            }
            onDeleteSelectedRows={(pks) => {
              if (sourceTable) grid.onDeleteRows(sourceTable, pks, rows);
            }}
            onLoadRows={(limit, offset) => grid.onLoadPage(result, limit, offset)}
            pagination={
              result.pageSize === undefined
                ? undefined
                : { pageSize: result.pageSize, offset: result.pageOffset ?? 0 }
            }
            onFetchAllRows={loadAllRows}
            onLookup={grid.onLookup}
            onOpenTable={grid.onOpenTable}
            exportTriggerRef={exportTriggerRef}
            toolbarLeading={
              <ResultSubTabs
                disabled={false}
                rows={rows.length}
                result={result}
                activeSubTab={activeSubTab}
                onSubTab={setActiveSubTab}
              />
            }
            toolbarTrailing={
              <>
                {!editable && analysis.readOnlyReason && (
                  <span
                    title={analysis.readOnlyReason}
                    className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-muted text-muted-foreground border border-border text-[0.625rem] font-sans font-medium whitespace-nowrap cursor-help"
                  >
                    <Lock className="w-3 h-3" />
                    {t('editor.results.readOnly')}
                  </span>
                )}
                <ExecutionSummary result={result} />
              </>
            }
          />
        </motion.div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col bg-background overflow-hidden font-label text-xs select-none min-h-0">
      <ResultsToolbar
        dialect={dialect}
        disabled={isLoading}
        rows={rows.length}
        result={result}
        activeSubTab={activeSubTab}
        onSubTab={setActiveSubTab}
        loadAllRows={loadAllRows}
        exportTriggerRef={exportTriggerRef}
      />

      {isLoading ? (
        <ResultsSkeleton />
      ) : (
        <motion.div
          key="rows"
          variants={fade}
          initial="initial"
          animate="animate"
          className="flex-1 table-scroll-port"
        >
          {activeSubTab === 'explain' && result.explainPlan ? (
            <div className="p-2">
              <ExplainPlanView planNode={result.explainPlan} />
            </div>
          ) : rows.length === 0 ? (
            <div className="p-8 text-center text-muted-foreground">
              {outcome.message}
            </div>
          ) : (
            <table className="text-left text-data font-mono">
              <thead>
                <tr>
                  {columns.map((col) => (
                    <th
                      key={col}
                      className="px-3 py-2 border-r border-b border-border text-foreground font-bold whitespace-nowrap bg-card"
                    >
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-accent/60 transition-colors">
                    {columns.map((col) => {
                      const val = row[col];
                      return (
                        <td key={col} className="px-3 py-2 border-r border-border whitespace-nowrap text-foreground">
                          {val === null || val === undefined ? (
                            <span className="text-muted-foreground/60 italic">NULL</span>
                          ) : typeof val === 'object' ? (
                            JSON.stringify(val)
                          ) : (
                            String(val)
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </motion.div>
      )}
    </div>
  );
}
