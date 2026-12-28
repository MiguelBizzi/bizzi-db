import React, { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Check, FileInput, Filter, Plus, Trash2, Search, RefreshCw, X } from 'lucide-react';
import { dialectModule } from '@db/database';
import { TableSchema, FilterClause, type ColumnDefinition, type DatabaseDialect } from '../../types';
import { Select, SelectOption } from '../ui/Select';
import { Checkbox } from '../ui/Checkbox';
import { DataExportMenu } from '../DataExport/DataExportMenu';
import { ColumnVisibilityMenu } from './ColumnVisibilityMenu';
import { FilterExpressionInput, type FilterExpressionInputHandle } from './FilterExpressionInput';
import {
  createDefaultFilter,
  filterNeedsValue,
  filterRuleFieldsClass,
  isFilterIncomplete,
} from '../../lib/tableFilters';
import { commitFilterExpression, startCondition, valueHintsFromRows } from '../../lib/filterExpression';
import type { Paradigm } from '@db/shared';
import { workspaceCopy } from '../../lib/vocabulary';
import { shortcutLabel } from '../../lib/commands/shortcutLabel';
import { sqlCellCodec, type CellCodec } from '../../lib/cellCodec';
import { useI18n } from '../../i18n';

const REFRESH_SHORTCUT = shortcutLabel('conn.refreshTable');

interface TableToolbarProps {
  table: TableSchema;
  dialect: DatabaseDialect;
  searchTerm: string;
  onSearchChange: (val: string) => void;
  filters: FilterClause[];
  onRemoveFilter: (id: string) => void;
  onUpdateFilter: (id: string, field: keyof FilterClause, val: any) => void;
  onSetFilters: (filters: FilterClause[]) => void;
  showFilters: boolean;
  onShowFiltersChange: (show: boolean) => void;
  hiddenColumns: string[];
  onHiddenColumnsChange: (hidden: string[]) => void;
  selectedRowsCount: number;
  /** "query" drops search and filters, which make little sense on a SQL result. */
  variant?: 'table' | 'query';
  readOnly?: boolean;
  readOnlyReason?: string;
  leading?: React.ReactNode;
  trailing?: React.ReactNode;
  onInsertRow: () => void;
  /** Absent hides the button. */
  onImport?: () => void;
  /** Why rows cannot be imported now. */
  importBlockedReason?: string | null;
  onDeleteSelectedRows: () => void;
  exportRows: Record<string, unknown>[];
  /** See `DataExportInput.columnNames`. */
  exportColumnNames?: ReadonlyMap<string, string>;
  /** See `DataExportInput.binaryColumns`. */
  exportBinaryColumns?: ReadonlySet<string>;
  /** Fetches every row, so Copy and Export cover more than the loaded page. */
  fetchAllRows?: () => Promise<Record<string, unknown>[]>;
  onRefresh: () => void;
  isLoading?: boolean;
  /** Handle to the filter expression input, set while the filter panel is open. */
  filterInputRef?: RefObject<FilterExpressionInputHandle | null>;
  /** Receives the Export menu's default CSV export (see `DataExportMenu`). */
  exportTriggerRef?: RefObject<(() => void) | null>;
  cellCodec?: CellCodec;
  /** Fields the filter bar names and suggests; `table.columns` when unset. */
  filterColumns?: ColumnDefinition[];
  /** Replaces the Filters button and panel, for a view that filters some other way. */
  filterBar?: React.ReactNode;
  /** Ends the error for an OR in the filter expression. */
  filterErrorHint?: string;
  /** Replaces the row Copy/Export menu. */
  exportMenu?: React.ReactNode;
  /** A newer `revision` appends `column = ` to the filter draft and focuses the input. */
  filterDraftRequest?: FilterDraftRequest;
  paradigm?: Paradigm;
}

export interface FilterDraftRequest {
  column: string;
  revision: number;
}

export const TableToolbar: React.FC<TableToolbarProps> = ({
  table,
  dialect,
  searchTerm,
  onSearchChange,
  filters,
  onRemoveFilter,
  onUpdateFilter,
  onSetFilters,
  showFilters,
  onShowFiltersChange,
  hiddenColumns,
  onHiddenColumnsChange,
  selectedRowsCount,
  variant = 'table',
  readOnly = false,
  readOnlyReason,
  leading,
  trailing,
  onInsertRow,
  onImport,
  importBlockedReason,
  onDeleteSelectedRows,
  exportRows,
  exportColumnNames,
  exportBinaryColumns,
  fetchAllRows,
  onRefresh,
  isLoading = false,
  filterInputRef,
  exportTriggerRef,
  cellCodec = sqlCellCodec,
  filterColumns,
  filterBar,
  filterErrorHint,
  exportMenu,
  filterDraftRequest,
  paradigm = 'relational',
}) => {
  const { t, rich } = useI18n();
  const isQuery = variant === 'query';
  const showFilterBar = !isQuery && filterBar === undefined;
  const fields = filterColumns ?? table.columns;
  const insertBlocked = table.isView || readOnly;
  const insertTitle = readOnly
    ? (readOnlyReason ?? t('table.toolbar.readOnlyResult'))
    : table.isView
      ? t('table.toolbar.insertIntoView')
      : workspaceCopy(paradigm, t).insertHint;
  const loadingHint = t('table.toolbar.loadingHint');
  const [draft, setDraft] = useState('');
  const [expressionError, setExpressionError] = useState<string | null>(null);
  const columnNames = fields.map((column) => column.name);
  const handledDraftRevision = useRef(filterDraftRequest?.revision);
  const focusDraftOnShow = useRef(false);
  useEffect(() => {
    if (!filterDraftRequest || filterDraftRequest.revision === handledDraftRevision.current) return;
    handledDraftRevision.current = filterDraftRequest.revision;
    setDraft((current) => startCondition(current, filterDraftRequest.column, dialect));
    setExpressionError(null);
    focusDraftOnShow.current = true;
  }, [filterDraftRequest, dialect]);
  useEffect(() => {
    if (!showFilters || !focusDraftOnShow.current) return;
    focusDraftOnShow.current = false;
    filterInputRef?.current?.focus();
  }, [showFilters, draft, filterInputRef]);
  const valueHints = useMemo(
    () => valueHintsFromRows(fields, exportRows, undefined, cellCodec),
    [fields, exportRows, cellCodec]
  );

  const submitExpression = (text: string): boolean => {
    const result = commitFilterExpression(text, filters, columnNames, {
      nextId: (index) => `f_expr_${Date.now()}_${index}`,
      orHint: filterErrorHint,
    }, t);
    if (result.kind === 'commit') {
      onSetFilters(result.filters);
      setDraft('');
      setExpressionError(null);
      return true;
    }
    if (result.kind === 'invalid') {
      setExpressionError(result.message);
      return false;
    }
    setExpressionError(null);
    return false;
  };

  const [editingId, setEditingId] = useState<string | null>(null);
  // Other ways of opening the panel (cell filter, command) keep focus where it was.
  const [focusInputOnShow, setFocusInputOnShow] = useState(false);

  const openFilters = () => {
    setFocusInputOnShow(true);
    onShowFiltersChange(true);
  };

  const addCondition = () => {
    const condition = createDefaultFilter(fields[0]?.name ?? 'id');
    onSetFilters([...filters, condition]);
    setEditingId(condition.id);
  };

  const removeCondition = (id: string) => {
    onRemoveFilter(id);
    if (editingId === id) setEditingId(null);
  };

  const operatorOptions: SelectOption<FilterClause['operator']>[] = [
    { value: '=', label: '=' },
    { value: '!=', label: '!=' },
    { value: '>', label: '>' },
    { value: '<', label: '<' },
    { value: '>=', label: '>=' },
    { value: '<=', label: '<=' },
    { value: 'LIKE', label: 'LIKE' }, // i18n-ignore: SQL operator
    { value: 'ILIKE', label: dialectModule(dialect)?.capabilities.ilike === false ? 'LIKE' : 'ILIKE' },
    { value: 'IN', label: 'IN' }, // i18n-ignore: SQL operator
    { value: 'IS NULL', label: 'IS NULL' }, // i18n-ignore: SQL operator
    { value: 'IS NOT NULL', label: 'IS NOT NULL' }, // i18n-ignore: SQL operator
  ];

  return (
    <div className="bg-card border-b border-border p-2.5 flex flex-col gap-2 shrink-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          {leading}

          {!isQuery && (
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-2 text-muted-foreground" />
            <input
              type="text"
              placeholder={workspaceCopy(paradigm, t).searchPlaceholder}
              value={searchTerm}
              onChange={(e) => onSearchChange(e.target.value)}
              className="pl-8 pr-3 py-1 bg-background border border-border rounded-lg text-xs font-mono placeholder:font-label text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary w-48 sm:w-60"
            />
          </div>
          )}

          {showFilterBar && (
          <button
            type="button"
            onClick={() => (showFilters ? onShowFiltersChange(false) : openFilters())}
            className={`pressable flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors ${
              filters.length > 0 || showFilters
                ? 'bg-primary/20 text-primary border-primary/40'
                : 'bg-background text-muted-foreground border-border hover:bg-accent hover:text-foreground'
            }`}
          >
            <Filter className="w-3.5 h-3.5" />
            <span>{t('table.toolbar.filtersCount', { count: String(filters.length) })}</span>
          </button>
          )}

          <ColumnVisibilityMenu
            columns={table.columns}
            hiddenColumns={hiddenColumns}
            onHiddenColumnsChange={onHiddenColumnsChange}
            disabled={isLoading}
          />

          <button
            onClick={onInsertRow}
            disabled={insertBlocked}
            title={insertTitle}
            className="pressable flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 text-xs font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-emerald-600/20"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{workspaceCopy(paradigm, t).insert}</span>
          </button>

          {!isQuery && onImport && (
            <button
              onClick={onImport}
              disabled={Boolean(importBlockedReason)}
              title={importBlockedReason ?? t('import.buttonTitle', { shortcut: shortcutLabel('file.import') })}
              className="pressable flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-background hover:bg-accent text-muted-foreground hover:text-foreground border border-border text-xs font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-background"
            >
              <FileInput className="w-3.5 h-3.5" />
              <span>{t('import.button')}</span>
            </button>
          )}

          {selectedRowsCount > 0 && (
            <button
              onClick={onDeleteSelectedRows}
              className="pressable flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 border border-rose-500/30 text-xs font-medium transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{t('table.toolbar.deleteCount', { count: String(selectedRowsCount) })}</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {trailing}
          <button
            type="button"
            onClick={onRefresh}
            disabled={isLoading}
            title={
              isLoading
                ? loadingHint
                : isQuery
                  ? t('table.toolbar.rerunQuery')
                  : `${workspaceCopy(paradigm, t).refresh} (${REFRESH_SHORTCUT})`
            }
            aria-label={isQuery ? t('table.toolbar.rerunQuery') : workspaceCopy(paradigm, t).refresh}
            className="p-1.5 rounded-lg bg-background border border-border hover:bg-accent text-foreground transition-colors disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-background"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          </button>

          {exportMenu ?? (
          <DataExportMenu
            columns={table.columns.map((column) => column.name)}
            columnNames={exportColumnNames}
            binaryColumns={exportBinaryColumns}
            rows={exportRows}
            loadAllRows={selectedRowsCount > 0 ? undefined : fetchAllRows}
            tableName={table.name}
            schema={table.schema}
            identityInsert={table.columns.some((column) => column.identity != null)}
            dialect={dialect}
            disabled={isLoading}
            disabledReason={loadingHint}
            exportTriggerRef={exportTriggerRef}
          />
          )}
        </div>
      </div>

      {!isQuery && filterBar}

      {showFilterBar && showFilters && (
        <div className="p-2.5 bg-background border border-border rounded-xl space-y-2 field-message">
          <div className="flex items-start gap-2">
            <div className="flex-1 min-w-0">
              <FilterExpressionInput
                ref={filterInputRef}
                value={draft}
                onChange={(text) => {
                  setDraft(text);
                  setExpressionError(null);
                }}
                onSubmit={submitExpression}
                columns={fields}
                dialect={dialect}
                valueHints={valueHints}
                error={expressionError}
                placeholder={t('table.toolbar.conditionPlaceholder', { column: columnNames[0] ?? 'id' })}
                autoFocus={focusInputOnShow}
              />
            </div>
            <button
              type="button"
              onClick={addCondition}
              // As tall as the filter input, whose text follows the code size.
              className="pressable shrink-0 flex items-center gap-1 h-[calc(var(--text-data)*4/3+0.75rem+2px)] px-2.5 rounded-lg border border-border bg-card text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
            >
              <Plus className="w-3 h-3" />
              <span>{t('table.toolbar.addCondition')}</span>
            </button>
          </div>

          {filters.length === 0 && (
            <p className="text-[0.6875rem] text-muted-foreground">
              {rich(
                'table.toolbar.conditionHint',
                { code: (chunk) => <span className="font-mono">{chunk}</span> },
                { first: columnNames[0] ?? 'id', second: columnNames[1] ?? 'name' }
              )}
            </p>
          )}

          {filters.length > 0 && (
            <ul className="flex flex-wrap gap-1.5">
              {filters.map((f) =>
                f.id === editingId ? (
                  <li
                    key={f.id}
                    className="flex items-center gap-2 w-full font-mono text-xs p-1.5 rounded-lg border border-primary/40 bg-card"
                  >
                    <div className={filterRuleFieldsClass(f.enabled)}>
                      <Select
                        size="sm"
                        className="w-40"
                        searchable
                        value={f.column}
                        options={fields.map((c) => ({ value: c.name, label: c.name }))}
                        onChange={(value) => onUpdateFilter(f.id, 'column', value)}
                        aria-label={t('table.toolbar.filterColumn')}
                      />
                      <Select
                        size="sm"
                        className="w-[8.5rem]"
                        value={f.operator}
                        options={operatorOptions}
                        onChange={(value) => onUpdateFilter(f.id, 'operator', value)}
                        aria-label={t('table.toolbar.filterOperator')}
                      />
                      {filterNeedsValue(f.operator) && (
                        <input
                          type="text"
                          value={f.value}
                          onChange={(e) => onUpdateFilter(f.id, 'value', e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') setEditingId(null);
                          }}
                          placeholder={t('table.toolbar.valuePlaceholder')}
                          aria-label={t('table.toolbar.filterValue')}
                          className="placeholder:font-label bg-background border border-border rounded-lg h-7 px-2 text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary w-44"
                        />
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="ml-auto p-1 text-muted-foreground hover:text-foreground transition-colors"
                      aria-label={t('table.toolbar.doneEditing')}
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeCondition(f.id)}
                      className="p-1 text-muted-foreground hover:text-destructive transition-colors"
                      aria-label={t('table.toolbar.removeFilter')}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </li>
                ) : (
                  <li
                    key={f.id}
                    className="flex items-center gap-1.5 h-7 pl-2 pr-1 max-w-full rounded-lg border border-border bg-card font-mono text-xs"
                  >
                    <Checkbox
                      checked={f.enabled}
                      onCheckedChange={(checked) => onUpdateFilter(f.id, 'enabled', checked)}
                      aria-label={t(f.enabled ? 'table.toolbar.disableFilter' : 'table.toolbar.enableFilter')}
                    />
                    <button
                      type="button"
                      onClick={() => setEditingId(f.id)}
                      title={isFilterIncomplete(f) ? t('table.toolbar.incomplete') : t('table.toolbar.editCondition')}
                      className={`${filterRuleFieldsClass(f.enabled)} hover:opacity-100 text-left`}
                    >
                      <span className="text-foreground truncate">{f.column}</span>
                      <span className="text-muted-foreground shrink-0">{f.operator}</span>
                      {filterNeedsValue(f.operator) && (
                        <span
                          className={`truncate ${f.value ? 'text-primary' : 'text-muted-foreground italic font-label'}`}
                        >
                          {f.value || t('table.toolbar.valueEmpty')}
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => removeCondition(f.id)}
                      className="p-1 text-muted-foreground hover:text-destructive transition-colors"
                      aria-label={t('table.toolbar.removeFilter')}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </li>
                )
              )}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
