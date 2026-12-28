import type { Paradigm } from '@db/shared';
import React, {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { AnimatePresence } from 'motion/react';
import { engineMeta } from "@db/database";
import {
  Key,
  Link,
  ArrowUp,
  ArrowDown,
  Plus,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
} from "lucide-react";
import {
  TableSchema,
  PendingModifications,
  FilterClause,
  SortClause,
  ColumnDefinition,
  type DatabaseDialect,
} from "../../types";
import { TableToolbar, type FilterDraftRequest } from "./TableToolbar";
import { ReadOnlyNotice } from "../ui/ReadOnlyNotice";
import { keyStillIdentifies, primaryKeyColumns, rowKeyOf, rowKeyText } from "../../lib/rowKey";
import { rowsLockedReason, rowsReadOnlyReason } from "../../lib/schemaScope";
import type { FilterExpressionInputHandle } from "./FilterExpressionInput";
import { registerScope, type CommandScope } from "../../lib/commands/commandBus";
import { useMenuModalGate } from "../../lib/commands/useMenuModalGate";
import { Checkbox } from "../ui/Checkbox";
import { JsonModal } from "./JsonModal";
import { InsertRowDrawer } from "./InsertRowDrawer";
import { ForeignKeyFloater } from "./ForeignKeyFloater";
import { ForeignKeySheet, type FkLookupFn } from "./ForeignKeySheet";
import {
  isSetColumnDefault,
  SET_COLUMN_DEFAULT,
} from "../../lib/pendingChanges";
import { activeCellValue, enterAction, findActiveRow, isPickedRow, type ActiveCell } from "../../lib/activeCell";
import {
  canOpenJson,
  isJsonColumn,
  resolveCellEdit,
  sqlCellCodec,
  type CellCodec,
  type CellSetAction,
} from "../../lib/cellCodec";
import {
  foreignKeyGoToFilter,
  foreignKeyPreviewSql,
  resolveReferencedTable,
} from "../../lib/foreignKeyLookup";
import { canChooseReferencedRow } from "../../lib/foreignKeySheet";
import { shortcutLabel } from "../../lib/commands/shortcutLabel";
import {
  activeFilters,
  applyTableView,
  filtersKey,
} from "../../lib/tableFilters";
import {
  estimatedRows,
  loadedPageNumber,
  observePage,
  pagerView,
  redirectPage,
  rowsScope,
  settlePage,
  type LoadedPage,
  type RowsSeen,
} from "../../lib/tablePaging";
import { shortColumnType } from "../../lib/columnTypeDisplay";
import {
  columnsDefineView,
  pruneCellToColumns,
  pruneFiltersToColumns,
  pruneHiddenColumns,
  pruneSortToColumns,
} from "../../lib/gridViewState";
import {
  canMutateCell,
  canSetDefault,
  canSetEmpty,
  canSetNull,
  cellFilterHint,
  filterFromCell,
  tableFooterRange,
  type CellFilterOp,
} from "../../lib/tableCellActions";
import { copyExport, DATA_EXPORT_FORMATS } from "../../lib/dataExport";
import { binaryColumnNames } from "../../lib/dialectQuote";
import { MessageError } from "../../lib/messageError";
import {
  isReadOnlyColumn,
  type InsertExtraField,
  type InsertFieldState,
  type InsertFormPreview,
} from "../../lib/insertRow";
import { toast } from "../../lib/toast";
import { useI18n, type T } from "../../i18n";
import { rowCountLabel } from "../../lib/format";
import { FORMAT_ICONS } from "../DataExport/DataExportMenu";
import { useDebouncedValue } from "../../lib/useDebouncedValue";
import { Select, SelectOption } from "../ui/Select";
import { ContextMenu, type ContextMenuItem } from "../ui/ContextMenu";
import {
  GRID_SELECT_COLUMN_WIDTH,
  columnOffsets,
  fitColumnWidths,
} from "../../lib/gridWindow";
import { gridMetrics } from "../../lib/gridMetrics";
import { useAppearanceValue } from "../../lib/appearance/appearance";
import { codeFontStack } from "../../lib/appearance/preferences";
import {
  editingCellWidth,
  estimateColumnWidths,
} from "../../lib/gridColumnWidths";
import {
  GridRow,
  SPACER_CELL,
  type CellMenuTarget,
  type GridRowActions,
} from "./GridRow";
import {
  useElementWidth,
  useGridWindow,
  useMonoCharWidth,
} from "./useGridWindow";

const HEADER_SPACER = "p-0 border-b border-border bg-card";

// The select column has a pixel width, which the label has to fit at every code size.
const NEW_ROW_LABEL_STYLE: React.CSSProperties = { fontSize: 9 };

const SKELETON_ROW_COUNT = 8;
const SKELETON_BAR_WIDTHS = [
  "w-[38%]",
  "w-[55%]",
  "w-[46%]",
  "w-[62%]",
  "w-[42%]",
  "w-[70%]",
];

const PAGE_SIZES = [50, 100, 250, 500, 1000];

const DEFAULT_PAGE_SIZE = 50;

interface TableDataGridProps {
  table: TableSchema;
  rows: Record<string, any>[];
  isLoading?: boolean;
  pendingModifications: PendingModifications;
  tables: TableSchema[];
  onUpdateCell: (
    primaryKeyValue: any,
    columnName: string,
    oldVal: any,
    newVal: any,
  ) => void;
  onInsertRow: (sql: string) => Promise<{ error?: string }>;
  /** Offers Import in the toolbar. */
  onImport?: () => void;
  importBlockedReason?: string | null;
  onDeleteSelectedRows: (selectedRowPkValues: any[]) => void;
  onLoadRows: (
    limit: number,
    offset: number,
    filters: FilterClause[],
  ) => Promise<void>;
  onLookup: FkLookupFn;
  /** With a filter, the table opens showing only the rows it matches. */
  onOpenTable: (table: TableSchema, filter?: FilterClause) => void;
  /** A filter another tab asked this table to show; applied once, then reported through `onFilterRequestHandled`. */
  filterRequest?: FilterClause;
  onFilterRequestHandled?: () => void;
  /**
   * "query" renders a SQL result: no search or filters, and `onLoadRows` loads
   * a page of the query instead of a page of a table.
   */
  variant?: "table" | "query";
  /**
   * The page `rows` already holds. A table grid shows it without fetching
   * again; a query result is paged only when this is set, and shown whole
   * (no pagination footer) otherwise.
   */
  pagination?: { pageSize: number; offset: number; filters?: FilterClause[] };
  /**
   * The page `rows` came from, for a table or collection. Unset for a query, whose
   * `table.rowCount` is an exact count; a table's is only the server's estimate.
   */
  loadedPage?: LoadedPage;
  /** An exact count of the rows `loadedPage` is a page of, once the database has counted them. */
  matchCount?: number;
  /** Fetches every row of the table or query; Copy and Export use it unless rows are selected. */
  onFetchAllRows?: () => Promise<Record<string, unknown>[]>;
  /** Disables selection, editing, inserting and deleting. */
  readOnly?: boolean;
  readOnlyReason?: string;
  /** Result columns that cannot be edited (aliases, expressions). */
  readOnlyColumns?: ReadonlySet<string>;
  /** See `DataExportInput.columnNames`. */
  columnNames?: ReadonlyMap<string, string>;
  /** The query's binary columns; a table's are known from their types. */
  binaryColumns?: readonly string[];
  dialect: DatabaseDialect;
  /** Table that Add Row inserts into when `table` is only a projection of it. */
  insertTable?: TableSchema;
  toolbarLeading?: React.ReactNode;
  toolbarTrailing?: React.ReactNode;
  /**
   * Registers this grid as a menu bar command scope (Find, Insert Row, Delete Selected Rows,
   * Export). Only a table tab's grid does; a SQL result grid leaves the menu to its editor.
   */
  registerMenuScope?: boolean;
  /** True when this grid's tab is the active tab of the focused pane; menu commands then go here. */
  isFocusedPane?: boolean;
  /** Receives the toolbar Export menu's default CSV export; the grid keeps its own when unset. */
  exportTriggerRef?: RefObject<(() => void) | null>;
  /** How cell values are shown, edited and compared; pass a module constant. */
  cellCodec?: CellCodec;
  /** Columns whose name is a dotted path into nested fields, not one key. */
  nestedColumns?: ReadonlySet<string>;
  /** Fields the filter bar names and suggests; `table.columns` when unset. */
  filterColumns?: ColumnDefinition[];
  /**
   * Shown in place of the filter bar, on its own row under the toolbar; Find then does nothing
   * unless `onFind` is set.
   */
  filterBar?: React.ReactNode;
  /** Ends the filter bar's error for an OR, e.g. to name another way to write one. */
  filterErrorHint?: string;
  /** The filter bar's conditions when the grid mounts. */
  initialFilters?: FilterClause[];
  /** Replaces Find's default of opening and focusing the filter bar. */
  onFind?: () => void;
  /** A newer `revision` opens the filter bar with `column = ` added to its draft, caret at the end. */
  filterDraftRequest?: FilterDraftRequest;
  /** Replaces the toolbar's row Copy/Export menu. */
  exportMenu?: React.ReactNode;
  /** Shown in place of the rows, with the toolbar and pagination kept. */
  body?: React.ReactNode;
  /** Opens the insert drawer once (the sidebar's insert item opened this tab). */
  insertRequested?: boolean;
  onInsertRequestHandled?: () => void;
  /** Replaces the drawer's SQL; see `InsertRowDrawer` `statementFor`. */
  insertStatementFor?: (
    table: TableSchema,
    fields: Record<string, InsertFieldState>,
    extra: InsertExtraField[],
  ) => string;
  insertStatementLabel?: string;
  insertExtraFields?: { types: { value: string; label: string }[] };
  insertInitialFields?: Record<string, InsertFieldState>;
  /** Wording for the insert controls; omitted means relational. */
  paradigm?: Paradigm;
  /** The drawer's fields for a copy of `row`; when set, the row menu offers Clone Row…. */
  cloneRowFields?: (row: Record<string, unknown>) => Record<string, InsertFieldState>;
  /** Offers "Write as JSON" in the insert drawer; `cloneOf` is the row Clone Row… opened it on. */
  onInsertAsJson?: (form: InsertFormPreview, cloneOf?: Record<string, unknown>) => void;
  /** The primary key values of the selected rows, after each change. */
  onSelectionChange?: (selectedRowPkValues: unknown[]) => void;
  columnActions?: (column: ColumnDefinition) => GridColumnAction[];
  /** Extra entries for a row's cell menu. */
  rowMenuActions?: (row: Record<string, unknown>) => GridColumnAction[];
  /** The active cell's column after each change; null when no cell is active. */
  onActiveColumnChange?: (column: string | null) => void;
}

export interface GridColumnAction {
  id: string;
  label: string;
  hint?: string;
  onSelect(): void;
}

interface GridContextMenu {
  kind: "cell" | "header";
  x: number;
  y: number;
  column: ColumnDefinition;
  rowPk?: unknown;
  rawValue?: unknown;
  displayValue?: unknown;
  row?: Record<string, unknown>;
  isPendingDelete?: boolean;
}

interface ForeignKeyFloaterState {
  targetTableName: string;
  targetColumn: string;
  value: unknown;
  anchor: DOMRect;
  loading: boolean;
  error?: string;
  table?: TableSchema;
  row: Record<string, unknown> | null;
}

export const TableDataGrid: React.FC<TableDataGridProps> = ({
  table,
  rows,
  isLoading = false,
  pendingModifications,
  tables,
  onUpdateCell,
  onInsertRow,
  onImport,
  importBlockedReason,
  onDeleteSelectedRows,
  onLoadRows,
  onLookup,
  onOpenTable,
  filterRequest,
  onFilterRequestHandled,
  variant = "table",
  pagination,
  loadedPage,
  matchCount,
  onFetchAllRows,
  readOnly = false,
  readOnlyReason,
  readOnlyColumns,
  columnNames,
  binaryColumns,
  dialect,
  insertTable,
  toolbarLeading,
  toolbarTrailing,
  registerMenuScope = false,
  isFocusedPane = false,
  exportTriggerRef,
  cellCodec = sqlCellCodec,
  nestedColumns,
  filterColumns,
  filterBar,
  filterErrorHint,
  initialFilters,
  onFind,
  filterDraftRequest,
  exportMenu,
  body,
  insertRequested,
  onInsertRequestHandled,
  insertStatementFor,
  insertStatementLabel,
  insertExtraFields,
  insertInitialFields,
  paradigm,
  cloneRowFields,
  onInsertAsJson,
  onSelectionChange,
  columnActions,
  rowMenuActions,
  onActiveColumnChange,
}) => {
  const { t, format, systemFormat } = useI18n();
  const pageSizeOptions = useMemo<SelectOption[]>(
    () => PAGE_SIZES.map((size) => ({ value: String(size), label: format.number(size) })),
    [format],
  );
  const isQuery = variant === "query";
  const lockedRowsReason = isQuery
    ? rowsReadOnlyReason(table, t)
    : rowsLockedReason(table, t);
  const keyColumns = useMemo(
    () => primaryKeyColumns({ columns: table.columns }),
    [table.columns],
  );
  // Without a key a row cannot be told from the others, but inserting is still safe.
  const rowsLocked = readOnly || keyColumns.length === 0;
  const paged = !isQuery || pagination !== undefined;
  const [searchInput, setSearchInput] = useState("");
  const searchTerm = useDebouncedValue(searchInput);
  const [filters, setFilters] = useState<FilterClause[]>(
    () => initialFilters ?? pagination?.filters ?? [],
  );
  const [sort, setSort] = useState<SortClause | null>(null);
  const [selectedRowPks, setSelectedRowPks] = useState<any[]>([]);
  const onSelectionChangeRef = useRef(onSelectionChange);
  onSelectionChangeRef.current = onSelectionChange;
  useEffect(() => {
    onSelectionChangeRef.current?.(selectedRowPks);
  }, [selectedRowPks]);
  const [activeCell, setActiveCell] = useState<ActiveCell | null>(null);
  const onActiveColumnChangeRef = useRef(onActiveColumnChange);
  onActiveColumnChangeRef.current = onActiveColumnChange;
  const activeColumnName = activeCell?.column ?? null;
  useEffect(() => {
    onActiveColumnChangeRef.current?.(activeColumnName);
  }, [activeColumnName]);
  const [fkSheet, setFkSheet] = useState<{
    rowPk: unknown;
    column: ColumnDefinition;
    oldValue: unknown;
    currentValue: string | null;
    target: TableSchema;
  } | null>(null);
  // Kept apart from fkSheet so the sheet keeps its props while it animates out.
  const [fkSheetOpen, setFkSheetOpen] = useState(false);
  const [editingCell, setEditingCell] = useState<{
    rowPk: any;
    column: string;
    value: string;
    error?: string;
  } | null>(null);
  const [jsonModalState, setJsonModalState] = useState<{
    isOpen: boolean;
    columnName: string;
    rowPk: unknown;
    /** The key columns `rowPk` was read with; a schema refresh can change them while the dialog is open. */
    keyColumns: readonly string[];
    value: unknown;
  }>({ isOpen: false, columnName: "", rowPk: null, keyColumns: [], value: null });
  // Filters run in the database, so a rule edit refetches (debounced while typing).
  const completeFilters = useMemo(() => activeFilters(filters), [filters]);
  const appliedFilters = useDebouncedValue(completeFilters);
  const appliedFiltersRef = useRef(appliedFilters);
  appliedFiltersRef.current = appliedFilters;
  const appliedKey = useMemo(() => filtersKey(appliedFilters), [appliedFilters]);
  // A different set of filters is a different result: back to its first page.
  const [pageState, setPageState] = useState(() => ({
    page: pagination ? Math.floor(pagination.offset / pagination.pageSize) + 1 : 1,
    filterKey: appliedKey,
  }));
  const page = pageState.filterKey === appliedKey ? pageState.page : 1;
  const setPage = (next: number) =>
    setPageState({ page: next, filterKey: appliedKey });
  const [pageSize, setPageSize] = useState(
    pagination?.pageSize ?? DEFAULT_PAGE_SIZE,
  );
  const [insertOpen, setInsertOpen] = useState(false);
  // Clone Row…'s prefilled fields; undefined opens the drawer on `insertInitialFields`.
  const [insertFields, setInsertFields] = useState<
    Record<string, InsertFieldState> | undefined
  >();
  const [insertCloneOf, setInsertCloneOf] = useState<Record<string, unknown>>();
  const [pendingLoad, setPendingLoad] = useState(false);
  const [fkFloater, setFkFloater] = useState<ForeignKeyFloaterState | null>(
    null,
  );
  const [showFilters, setShowFilters] = useState(() => (initialFilters?.length ?? 0) > 0);
  const [hiddenColumns, setHiddenColumns] = useState<string[]>([]);
  const [contextMenu, setContextMenu] = useState<GridContextMenu | null>(null);
  const fkLookupGen = useRef(0);
  const loading = isLoading || pendingLoad;
  const visibleColumns = useMemo(
    () => table.columns.filter((col) => !hiddenColumns.includes(col.name)),
    [table.columns, hiddenColumns],
  );
  // A schema change can drop or rename columns while the tab stays open.
  const columnNamesKey = useMemo(
    () => JSON.stringify(table.columns.map((column) => column.name)),
    [table.columns],
  );
  useEffect(() => {
    if (!columnsDefineView(paradigm)) return;
    const names: string[] = JSON.parse(columnNamesKey);
    setHiddenColumns((prev) => pruneHiddenColumns(prev, names));
    setSort((prev) => pruneSortToColumns(prev, names));
    setFilters((prev) => pruneFiltersToColumns(prev, names));
    setActiveCell((prev) => pruneCellToColumns(prev, names));
    setEditingCell((prev) => pruneCellToColumns(prev, names));
  }, [columnNamesKey, paradigm]);
  const closeContextMenu = useCallback(() => setContextMenu(null), []);
  const lockedColumns = useMemo(() => {
    const names = new Set(readOnlyColumns);
    for (const column of table.columns) {
      if (isReadOnlyColumn(column)) names.add(column.name);
    }
    return names;
  }, [readOnlyColumns, table.columns]);
  const isCellLocked = (columnName: string) =>
    rowsLocked || lockedColumns.has(columnName);
  const dataColSpan = visibleColumns.length + (rowsLocked ? 0 : 1);
  const leadingWidth = rowsLocked ? 0 : GRID_SELECT_COLUMN_WIDTH;
  const portRef = useRef<HTMLDivElement>(null);
  const filterInputRef = useRef<FilterExpressionInputHandle>(null);
  const ownExportTriggerRef = useRef<(() => void) | null>(null);
  const exportRef = exportTriggerRef ?? ownExportTriggerRef;
  const focusFilterOnShow = useRef(false);
  const scopeRef = useRef<CommandScope | null>(null);
  const scopeId = useId();

  const onLoadRowsRef = useRef(onLoadRows);
  onLoadRowsRef.current = onLoadRows;

  const [learned, setLearned] = useState<{
    from?: LoadedPage;
    seen: RowsSeen | null;
  }>({ seen: null });
  if (loadedPage && learned.from !== loadedPage) {
    setLearned({
      from: loadedPage,
      seen: observePage(learned.seen, loadedPage, table.id),
    });
  }

  const pageScope = rowsScope(table.id, {
    limit: pageSize,
    filters: appliedFilters,
    revision: loadedPage?.revision ?? 0,
  });
  const shownPage =
    loadedPage && filtersKey(activeFilters(loadedPage.filters)) === appliedKey
      ? loadedPage
      : undefined;
  const onScreen =
    shownPage?.limit === pageSize && loadedPageNumber(shownPage) === page;
  const pager = {
    page,
    pageSize,
    rows: onScreen ? shownPage.rowCount : null,
    seen: learned.seen?.scope === pageScope ? learned.seen : null,
    exact: isQuery ? table.rowCount : shownPage && matchCount,
    estimate: estimatedRows(table.rowCount, {
      filtered: appliedFilters.length > 0,
      otherRows: loadedPage !== undefined && !shownPage && !loading,
    }),
  };
  // A query's page is settled before it is asked for; a table's only once the page has loaded.
  const safePage = (isQuery && redirectPage(pager)) || page;
  const { total, pageCount, rangeStart, rangeEnd, emptyPage, hasNext } =
    pagerView({ ...pager, page: safePage });

  const requestKey = (size: number, number: number) =>
    `${table.id}:${size}:${number}:${appliedKey}`;
  const currentKey = requestKey(pageSize, safePage);
  // Rows handed in with `pagination` are already loaded; only a different page is fetched.
  const requestedPage = useRef(pagination ? currentKey : null);
  const redirectedFrom = useRef<LoadedPage | undefined>(undefined);

  useEffect(() => {
    if (loading || !shownPage || requestedPage.current !== currentKey) return;
    const next = settlePage(pager, shownPage, redirectedFrom.current);
    if (!next) return;
    if (next.load) {
      redirectedFrom.current = shownPage;
      goToPage(next.page);
      return;
    }
    requestedPage.current = requestKey(next.pageSize, next.page);
    setPageSize(next.pageSize);
    setPage(next.page);
  }, [loading, shownPage, currentKey, matchCount, table.rowCount]);

  useEffect(() => {
    if (!paged) return;
    if (requestedPage.current === currentKey) return;
    requestedPage.current = currentKey;
    let cancelled = false;
    void onLoadRowsRef
      .current(pageSize, (safePage - 1) * pageSize, appliedFiltersRef.current)
      .finally(() => {
        if (!cancelled) setPendingLoad(false);
      });
    return () => {
      cancelled = true;
    };
  }, [pageSize, safePage, table.id, paged, appliedKey]);

  useEffect(() => {
    if (page !== safePage) setPage(safePage);
  }, [page, safePage]);

  const handleSortToggle = (colName: string) => {
    if (loading) return;
    if (sort?.column === colName) {
      if (sort.direction === "ASC") {
        setSort({ column: colName, direction: "DESC" });
      } else {
        setSort(null);
      }
    } else {
      setSort({ column: colName, direction: "ASC" });
    }
  };

  // Scrolling re-renders this component, so the filtered rows stay memoised.
  const filteredRows = useMemo(
    () =>
      applyTableView(rows, { searchTerm, sort, columns: table.columns }, cellCodec),
    [rows, searchTerm, sort, table.columns, cellCodec],
  );
  const exportBinaryColumns = useMemo(
    () => new Set([...binaryColumnNames(dialect, table.columns), ...(binaryColumns ?? [])]),
    [dialect, table.columns, binaryColumns],
  );

  const rowKey = cellCodec.rowKey ?? rowKeyText;
  const selectedPkSet = useMemo(
    () => new Set(selectedRowPks.map(rowKey)),
    [selectedRowPks, rowKey],
  );
  const pendingByRow = useMemo(() => {
    const byRow = new Map<
      string,
      Record<string, (typeof pendingModifications.updates)[number]>
    >();
    for (const update of pendingModifications.updates) {
      const pk = rowKey(update.primaryKeyValue);
      let cells = byRow.get(pk);
      if (!cells) byRow.set(pk, (cells = {}));
      if (!cells[update.columnName]) cells[update.columnName] = update;
    }
    return byRow;
  }, [pendingModifications.updates, rowKey]);
  const pendingDeletePks = useMemo(
    () =>
      new Set(pendingModifications.deletes.map((d) => rowKey(d.primaryKeyValue))),
    [pendingModifications.deletes, rowKey],
  );

  const exportRows = useMemo(
    () =>
      selectedPkSet.size > 0
        ? filteredRows.filter((row) => selectedPkSet.has(rowKey(rowKeyOf(keyColumns, row))))
        : filteredRows,
    [filteredRows, selectedPkSet, keyColumns, rowKey],
  );

  // Only rows and columns near the viewport are mounted, so column widths
  // are computed from the data instead of measured from a full table.
  const codeSize = useAppearanceValue((preferences) => preferences.codeSize);
  const codeFont = useAppearanceValue(codeFontStack);
  const metrics = useMemo(() => gridMetrics(codeSize), [codeSize]);
  const { rowHeight, headerHeight, typeCharWidth } = metrics;
  const rowStyle = useMemo<React.CSSProperties>(() => ({ height: rowHeight }), [rowHeight]);
  const charWidth = useMonoCharWidth(`${codeSize}px ${codeFont}`);
  const baseColumnWidths = useMemo(
    () =>
      estimateColumnWidths(visibleColumns, rows, {
        charWidth,
        typeCharWidth,
        pending: pendingModifications.updates,
        codec: cellCodec,
      }),
    [visibleColumns, rows, charWidth, typeCharWidth, pendingModifications.updates, cellCodec],
  );
  const editingColumn = editingCell?.column;
  const editingText = editingCell?.value ?? "";
  const naturalColumnWidths = useMemo(() => {
    if (editingColumn === undefined) return baseColumnWidths;
    const index = visibleColumns.findIndex((c) => c.name === editingColumn);
    if (index < 0) return baseColumnWidths;
    const widened = [...baseColumnWidths];
    widened[index] = Math.max(
      widened[index],
      editingCellWidth(editingText, charWidth),
    );
    return widened;
  }, [baseColumnWidths, visibleColumns, editingColumn, editingText, charWidth]);

  const portWidth = useElementWidth(portRef);
  const columnWidths = useMemo(
    () => fitColumnWidths(naturalColumnWidths, portWidth - leadingWidth),
    [naturalColumnWidths, portWidth, leadingWidth],
  );
  const offsets = useMemo(() => columnOffsets(columnWidths), [columnWidths]);
  const tableWidth = leadingWidth + offsets[offsets.length - 1];

  const itemCount = filteredRows.length + pendingModifications.inserts.length;
  const range = useGridWindow({
    portRef,
    rowCount: itemCount,
    offsets,
    leadingWidth,
    rowHeight,
    headerHeight,
  });
  const colStart = Math.min(range.colStart, visibleColumns.length);
  const colEnd = Math.min(range.colEnd, visibleColumns.length);
  const windowColumns = visibleColumns.slice(colStart, colEnd);
  const leftSpan = colStart;
  const rightSpan = visibleColumns.length - colEnd;
  const dataRowStart = Math.min(range.rowStart, filteredRows.length);
  const dataRowEnd = Math.min(range.rowEnd, filteredRows.length);
  const insertRowStart = Math.max(range.rowStart - filteredRows.length, 0);
  const insertRowEnd = Math.max(range.rowEnd - filteredRows.length, 0);
  const topSpacerHeight = range.rowStart * rowHeight;
  const bottomSpacerHeight = Math.max(0, itemCount - range.rowEnd) * rowHeight;

  const handleRefresh = async () => {
    if (loading) return;
    setEditingCell(null);
    setPendingLoad(true);
    try {
      await onLoadRows(pageSize, (safePage - 1) * pageSize, appliedFilters);
    } finally {
      setPendingLoad(false);
    }
  };

  const goToPage = (next: number) => {
    if (next === page) return;
    setPendingLoad(true);
    setPage(next);
  };

  const handlePageSizeChange = (nextSize: number) => {
    setPendingLoad(true);
    setPageSize(nextSize);
    setPage(1);
  };

  const allSelected =
    filteredRows.length > 0 &&
    filteredRows.every((r) => selectedPkSet.has(rowKey(rowKeyOf(keyColumns, r))));

  const handleToggleSelectAll = () => {
    if (loading) return;
    if (allSelected) {
      setSelectedRowPks([]);
    } else {
      setSelectedRowPks(filteredRows.map((r) => rowKeyOf(keyColumns, r)));
    }
  };

  const handleToggleRowSelect = (pkVal: any) => {
    const key = rowKey(pkVal);
    if (selectedPkSet.has(key)) {
      setSelectedRowPks(selectedRowPks.filter((id) => rowKey(id) !== key));
    } else {
      setSelectedRowPks([...selectedRowPks, pkVal]);
    }
  };

  // Stages the deletes; nothing is applied until the pending changes are committed.
  const handleDeleteSelected = () => {
    if (rowsLocked || selectedRowPks.length === 0) return;
    onDeleteSelectedRows(selectedRowPks);
    setSelectedRowPks([]);
  };

  // Menu bar commands, read through a ref: the scope below registers once per scope id.
  const insertBlocked = Boolean(table.isView) || readOnly;
  const openInsert = (fields?: Record<string, InsertFieldState>, cloneOf?: Record<string, unknown>) => {
    if (insertBlocked) return;
    setInsertFields(fields);
    setInsertCloneOf(cloneOf);
    setInsertOpen(true);
  };
  const menuActions = useRef({
    refresh: () => {},
    find: () => {},
    insertRow: () => {},
    deleteRows: () => {},
    exportCsv: () => {},
    chooseReferencedRow: () => {},
    openJson: () => {},
  });
  menuActions.current = {
    refresh: () => void handleRefresh(),
    find: () => {
      if (onFind) {
        onFind();
        return;
      }
      if (isQuery || filterBar !== undefined) return;
      if (showFilters) {
        filterInputRef.current?.focus();
        return;
      }
      // The input mounts with the filter panel; the effect below focuses it then.
      focusFilterOnShow.current = true;
      setShowFilters(true);
    },
    insertRow: () => openInsert(),
    deleteRows: handleDeleteSelected,
    exportCsv: () => exportRef.current?.(),
    chooseReferencedRow: () => {
      if (activeCell && activeRow) openCellEditor(activeRow.rowPk, activeCell.column);
    },
    openJson: () => {
      if (activeCell && activeRow && activeJson) openJson(activeCell.column, activeRow.rowPk, activeJson.value);
    },
  };

  useEffect(() => {
    if (!filterRequest) return;
    setFilters([filterRequest]);
    setShowFilters(true);
    onFilterRequestHandled?.();
    // Only a new request matters; the handler is allowed to change identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterRequest]);

  useEffect(() => {
    if (!insertRequested) return;
    menuActions.current.insertRow();
    onInsertRequestHandled?.();
    // Only a new request matters; the handler is allowed to change identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [insertRequested]);

  const openedDraftRevision = useRef(filterDraftRequest?.revision);
  useEffect(() => {
    if (!filterDraftRequest || filterDraftRequest.revision === openedDraftRevision.current) return;
    openedDraftRevision.current = filterDraftRequest.revision;
    setShowFilters(true);
  }, [filterDraftRequest]);

  useEffect(() => {
    if (!showFilters || !focusFilterOnShow.current) return;
    focusFilterOnShow.current = false;
    filterInputRef.current?.focus();
  }, [showFilters]);

  const isFocusedPaneRef = useRef(isFocusedPane);
  isFocusedPaneRef.current = isFocusedPane;
  const selectedCountRef = useRef(selectedRowPks.length);
  selectedCountRef.current = selectedRowPks.length;
  // The insert drawer and JSON editor count as modals for the menu bar, so its commands
  // (Close Tab, Export, Delete Rows…) do not act on the grid behind them.
  useMenuModalGate("grid:" + scopeId, insertOpen || jsonModalState.isOpen);
  useEffect(() => {
    if (!registerMenuScope) return;
    const scope = registerScope("grid:" + scopeId, {
      "conn.refreshTable": () => menuActions.current.refresh(),
      "edit.find": () => menuActions.current.find(),
      "edit.insertRow": () => menuActions.current.insertRow(),
      "edit.deleteRows": () => menuActions.current.deleteRows(),
      "file.export": () => menuActions.current.exportCsv(),
      "edit.chooseReferencedRow": () => menuActions.current.chooseReferencedRow(),
      "edit.openJson": () => menuActions.current.openJson(),
    });
    // Only the focused pane's grid is active, whatever order the panes mount in.
    scope.setActive(isFocusedPaneRef.current);
    scope.setContext({ selectedRowCount: selectedCountRef.current });
    if (isFocusedPaneRef.current) scope.claim();
    scopeRef.current = scope;
    return () => {
      scopeRef.current = null;
      scope.dispose();
    };
  }, [scopeId, registerMenuScope]);

  useEffect(() => {
    const scope = scopeRef.current;
    if (!scope) return;
    scope.setActive(isFocusedPane);
    if (isFocusedPane) scope.claim();
  }, [isFocusedPane]);

  useEffect(() => {
    scopeRef.current?.setContext({ selectedRowCount: selectedRowPks.length });
  }, [selectedRowPks.length]);

  const activeColumnDef = activeCell
    ? visibleColumns.find((column) => column.name === activeCell.column)
    : undefined;
  const activeRow = useMemo(
    () => activeCell && findActiveRow(activeCell, filteredRows, table.columns, rowKey),
    [activeCell, filteredRows, table.columns, rowKey],
  );
  const activeCellIsForeignKey =
    activeCell !== null &&
    activeRow !== null &&
    canChooseReferencedRow(activeColumnDef, {
      locked: isCellLocked(activeCell.column),
      pendingDelete: pendingDeletePks.has(rowKey(activeRow.rowPk)),
    });
  useEffect(() => {
    scopeRef.current?.setContext({ foreignKeyTarget: activeCellIsForeignKey });
  }, [activeCellIsForeignKey]);

  const cellDisplayValue = (row: Record<string, unknown>, column: string) => {
    const pending = pendingByRow.get(rowKey(rowKeyOf(keyColumns, row)))?.[column];
    return pending ? pending.newValue : row[column];
  };

  const openJson = (columnName: string, rowPk: unknown, value: unknown) =>
    setJsonModalState({ isOpen: true, columnName, rowPk, keyColumns, value });

  // Only while the cell is on screen, and not while its inline editor holds text that is not staged yet.
  const gridHidden = body !== undefined;
  const activeShown = useMemo(() => {
    if (!activeCell || !activeColumnDef || editingCell || gridHidden) return null;
    return activeCellValue({
      active: activeRow,
      column: activeCell.column,
      columns: table.columns,
      rowKey,
      pendingByRow,
      loading,
    });
  }, [activeCell, activeRow, activeColumnDef, editingCell, gridHidden, table.columns, pendingByRow, rowKey, loading]);
  const activeJson =
    activeShown && activeColumnDef && canOpenJson(activeShown.value, activeColumnDef, cellCodec) ? activeShown : null;
  const jsonCell = activeJson !== null;
  useEffect(() => {
    scopeRef.current?.setContext({ jsonCell });
  }, [jsonCell]);

  /** Opens the editor a double-click would: the referenced-row sheet for a foreign key. */
  const openCellEditor = (rowPk: unknown, columnName: string) => {
    const column = visibleColumns.find((c) => c.name === columnName);
    const key = rowKey(rowPk);
    const row = filteredRows.find((r) => rowKey(rowKeyOf(keyColumns, r)) === key);
    if (!column || !row || isCellLocked(columnName)) return;
    if (pendingDeletePks.has(key)) return;
    const display = cellDisplayValue(row, columnName);
    // Enter gets here while rows load; JSON waits for the new ones.
    if (cellCodec.isJson(display, column)) return;
    const text = cellCodec.editText(display, column);
    const target = column.foreignKey
      ? resolveReferencedTable(tables, table, column.foreignKey, dialect)
      : undefined;
    if (column.foreignKey && target) {
      setEditingCell(null);
      setActiveCell({ column: columnName, row, keyColumns });
      setFkSheet({
        rowPk,
        column,
        oldValue: row[columnName],
        currentValue: display === null || display === undefined ? null : text,
        target,
      });
      setFkSheetOpen(true);
      return;
    }
    setEditingCell({ rowPk, column: columnName, value: text });
  };

  const handleCellEditSubmit = (
    rowPk: any,
    colName: string,
    oldVal: any,
    newValStr: string,
    trigger: "enter" | "blur" = "enter",
  ) => {
    const column = table.columns.find((c) => c.name === colName);
    const outcome = resolveCellEdit(cellCodec, column, oldVal, newValStr, trigger, t);
    if (outcome.kind === "invalid" && outcome.keepEditing) {
      setEditingCell({ rowPk, column: colName, value: newValStr, error: outcome.message });
      return;
    }
    setEditingCell(null);
    if (outcome.kind === "invalid") toast.error(outcome.message);
    if (outcome.kind === "stage") onUpdateCell(rowPk, colName, oldVal, outcome.value);
  };


  const applyCellFilter = (
    columnName: string,
    op: CellFilterOp,
    value: unknown,
  ) => {
    setFilters((prev) => [
      ...prev,
      filterFromCell(columnName, op, value, undefined, cellCodec),
    ]);
    setShowFilters(true);
  };

  const openCellMenu = (event: React.MouseEvent, opts: CellMenuTarget) => {
    event.preventDefault();
    if (editingCell) return;
    setContextMenu({
      kind: "cell",
      x: event.clientX,
      y: event.clientY,
      ...opts,
    });
  };

  const openHeaderMenu = (
    event: React.MouseEvent,
    column: ColumnDefinition,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    setContextMenu({
      kind: "header",
      x: event.clientX,
      y: event.clientY,
      column,
    });
  };

  const columnActionItems: ContextMenuItem[] =
    (contextMenu && columnActions?.(contextMenu.column)) || [];
  const extraColumnItems: ContextMenuItem[] =
    columnActionItems.length > 0
      ? [{ id: "column-actions-separator", label: "", separator: true }, ...columnActionItems]
      : [];
  const rowActionItems: ContextMenuItem[] =
    (contextMenu?.kind === "cell" && contextMenu.row && rowMenuActions?.(contextMenu.row)) || [];
  const contextMenuItems: ContextMenuItem[] = contextMenu
    ? contextMenu.kind === "header"
      ? [...headerMenuItems({
          t,
          onSort: (direction) =>
            setSort({ column: contextMenu.column.name, direction }),
          onHide: () =>
            setHiddenColumns((prev) =>
              prev.includes(contextMenu.column.name)
                ? prev
                : [...prev, contextMenu.column.name],
            ),
        }), ...extraColumnItems]
      : [...cellMenuItems({
          t,
          table,
          columnNames,
          binaryColumns: exportBinaryColumns,
          column: contextMenu.column,
          displayValue: contextMenu.displayValue,
          rowPk: contextMenu.rowPk,
          row: contextMenu.row ?? {},
          isPendingDelete: Boolean(contextMenu.isPendingDelete),
          locked: isCellLocked(contextMenu.column.name),
          allowFilter: !isQuery,
          pendingModifications,
          dialect,
          codec: cellCodec,
          extraSetActions: cellCodec.extraSetActions?.(contextMenu.column, t) ?? [],
          onFilter: applyCellFilter,
          onChooseReferenced:
            contextMenu.rowPk !== undefined &&
            canChooseReferencedRow(contextMenu.column, {
              locked: isCellLocked(contextMenu.column.name),
              pendingDelete: Boolean(contextMenu.isPendingDelete),
            })
              ? () => {
                  setActiveCell({ column: contextMenu.column.name, row: contextMenu.row ?? {}, keyColumns });
                  openCellEditor(contextMenu.rowPk, contextMenu.column.name);
                }
              : undefined,
          commandScope: registerMenuScope,
          onOpenJson: canOpenJson(contextMenu.displayValue, contextMenu.column, cellCodec)
            ? () => {
                setActiveCell({ column: contextMenu.column.name, row: contextMenu.row ?? {}, keyColumns });
                openJson(contextMenu.column.name, contextMenu.rowPk, contextMenu.displayValue);
              }
            : undefined,
          onClone:
            cloneRowFields && contextMenu.row
              ? () => openInsert(cloneRowFields(contextMenu.row ?? {}), contextMenu.row)
              : undefined,
          cloneDisabled: insertBlocked,
          onSetValue: (newValue) => {
            if (contextMenu.rowPk === undefined) return;
            onUpdateCell(
              contextMenu.rowPk,
              contextMenu.column.name,
              contextMenu.rawValue,
              newValue,
            );
          },
        }), ...rowActionItems, ...extraColumnItems]
    : [];

  const closeFkFloater = useCallback(() => {
    fkLookupGen.current += 1;
    setFkFloater(null);
  }, []);

  const handleOpenForeignKey = async (
    event: React.MouseEvent<HTMLButtonElement>,
    fk: NonNullable<ColumnDefinition["foreignKey"]>,
    value: unknown,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    const gen = ++fkLookupGen.current;
    const target = resolveReferencedTable(tables, table, fk, dialect);
    setFkFloater({
      targetTableName: fk.targetTable,
      targetColumn: fk.targetColumn,
      value,
      anchor: event.currentTarget.getBoundingClientRect(),
      loading: true,
      table: target,
      row: null,
    });
    if (!target) {
      if (fkLookupGen.current !== gen) return;
      setFkFloater((prev) =>
        prev
          ? {
              ...prev,
              loading: false,
              error: t("table.grid.fkTableMissing", { table: fk.targetTable }),
            }
          : null,
      );
      return;
    }
    try {
      const res = await onLookup(
        foreignKeyPreviewSql(target, fk.targetColumn, value, dialect),
      );
      if (fkLookupGen.current !== gen) return;
      if (res.error) {
        setFkFloater((prev) =>
          prev ? { ...prev, loading: false, error: res.error } : null,
        );
        return;
      }
      const row =
        (res.rows?.[0] as Record<string, unknown> | undefined) ?? null;
      setFkFloater((prev) =>
        prev ? { ...prev, loading: false, row, error: undefined } : null,
      );
    } catch (e: unknown) {
      if (fkLookupGen.current !== gen) return;
      setFkFloater((prev) =>
        prev
          ? {
              ...prev,
              loading: false,
              error:
                e instanceof Error
                  ? e.message
                  : t("table.grid.fkLoadFailed"),
            }
          : null,
      );
    }
  };

  const jsonReadOnly =
    isCellLocked(jsonModalState.columnName) ||
    !keyStillIdentifies(table, jsonModalState.keyColumns, jsonModalState.rowPk) ||
    pendingDeletePks.has(rowKey(jsonModalState.rowPk));

  // Rows are memoised, so they get stable callbacks that always call the
  // latest handlers instead of closures that change on every render.
  const latestActions = useRef<GridRowActions>(null as never);
  latestActions.current = {
    toggleSelect: handleToggleRowSelect,
    activateCell: (column, row) => setActiveCell({ column, row, keyColumns }),
    openCellMenu,
    openJson,
    startEdit: (rowPk, column, value) => {
      if (visibleColumns.find((c) => c.name === column)?.foreignKey) {
        openCellEditor(rowPk, column);
      } else {
        setEditingCell({ rowPk, column, value });
      }
    },
    changeEdit: (value) =>
      setEditingCell((prev) =>
        prev ? { ...prev, value, error: undefined } : prev,
      ),
    submitEdit: handleCellEditSubmit,
    cancelEdit: () => setEditingCell(null),
    openForeignKey: (event, fk, value) =>
      void handleOpenForeignKey(event, fk, value),
  };
  const rowActions = useMemo<GridRowActions>(
    () => ({
      toggleSelect: (pk) => latestActions.current.toggleSelect(pk),
      activateCell: (c, r) => latestActions.current.activateCell(c, r),
      openCellMenu: (e, t) => latestActions.current.openCellMenu(e, t),
      openJson: (c, pk, v) => latestActions.current.openJson(c, pk, v),
      startEdit: (pk, c, v) => latestActions.current.startEdit(pk, c, v),
      changeEdit: (v) => latestActions.current.changeEdit(v),
      submitEdit: (pk, c, o, n, t) => latestActions.current.submitEdit(pk, c, o, n, t),
      cancelEdit: () => latestActions.current.cancelEdit(),
      openForeignKey: (e, fk, v) => latestActions.current.openForeignKey(e, fk, v),
    }),
    [],
  );

  return (
    <div
      className="flex flex-col h-full min-h-0 min-w-0 bg-background overflow-hidden font-sans select-none text-foreground"
      onFocus={() => scopeRef.current?.claim()}
      onMouseDownCapture={() => scopeRef.current?.claim()}
      data-import-target={onImport ? table.id : undefined}
    >
      <TableToolbar
        table={table}
        dialect={dialect}
        searchTerm={searchInput}
        onSearchChange={setSearchInput}
        filters={filters}
        onRemoveFilter={(id) => setFilters(filters.filter((f) => f.id !== id))}
        onUpdateFilter={(id, field, val) =>
          setFilters(
            filters.map((f) => (f.id === id ? { ...f, [field]: val } : f)),
          )
        }
        onSetFilters={setFilters}
        showFilters={showFilters}
        onShowFiltersChange={setShowFilters}
        hiddenColumns={hiddenColumns}
        onHiddenColumnsChange={setHiddenColumns}
        selectedRowsCount={selectedRowPks.length}
        variant={variant}
        readOnly={readOnly}
        readOnlyReason={readOnlyReason}
        leading={toolbarLeading}
        trailing={toolbarTrailing}
        onInsertRow={() => openInsert()}
        onImport={onImport}
        importBlockedReason={importBlockedReason}
        onDeleteSelectedRows={handleDeleteSelected}
        exportRows={exportRows}
        exportColumnNames={columnNames}
        exportBinaryColumns={exportBinaryColumns}
        fetchAllRows={onFetchAllRows}
        onRefresh={() => {
          void handleRefresh();
        }}
        isLoading={loading}
        filterInputRef={filterInputRef}
        exportTriggerRef={exportRef}
        cellCodec={cellCodec}
        filterColumns={filterColumns}
        filterBar={filterBar}
        filterErrorHint={filterErrorHint}
        filterDraftRequest={filterDraftRequest}
        paradigm={paradigm}
        exportMenu={exportMenu}
      />

      {lockedRowsReason && <ReadOnlyNotice message={lockedRowsReason} />}

      {body !== undefined && (
        <div className="flex-1 min-h-0 flex flex-col">{body}</div>
      )}

      <div
        ref={portRef}
        hidden={body !== undefined}
        tabIndex={-1}
        onKeyDown={(event) => {
          if (!activeCell || editingCell || event.target !== event.currentTarget) return;
          if (event.key === "Enter") {
            event.preventDefault();
            const action = activeColumnDef ? enterAction(activeShown, activeColumnDef, cellCodec) : "none";
            if (action === "json") menuActions.current.openJson();
            else if (action === "editor" && activeRow) openCellEditor(activeRow.rowPk, activeCell.column);
          } else if (event.key === "Escape") {
            setActiveCell(null);
          }
        }}
        className="flex-1 table-scroll-port focus:outline-none"
        aria-busy={loading}
        aria-live="polite"
      >
        <table
          className="text-left text-data font-mono"
          style={{ tableLayout: "fixed", width: tableWidth }}
        >
          <colgroup>
            {!rowsLocked && <col style={{ width: GRID_SELECT_COLUMN_WIDTH }} />}
            {visibleColumns.map((col, i) => (
              <col key={col.name} style={{ width: columnWidths[i] }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              {!rowsLocked && (
                <th
                  style={{ height: headerHeight }}
                  className="w-[40px] px-[12px] py-0 text-center border-r border-b border-border bg-card"
                >
                  <Checkbox
                    fixedSize
                    checked={allSelected}
                    onCheckedChange={handleToggleSelectAll}
                    aria-label={t("table.grid.selectAllRows")}
                  />
                </th>
              )}

              {leftSpan > 0 && <th colSpan={leftSpan} className={HEADER_SPACER} />}

              {windowColumns.map((col) => {
                const isSorted = sort?.column === col.name;
                return (
                  <th
                    key={col.name}
                    style={{ height: headerHeight }}
                    onClick={(event) => {
                      if (event.ctrlKey || event.metaKey || event.button !== 0)
                        return;
                      handleSortToggle(col.name);
                    }}
                    onContextMenu={(event) => openHeaderMenu(event, col)}
                    className="px-[12px] py-0 border-r border-b border-border bg-card font-semibold text-foreground hover:bg-accent cursor-pointer transition-colors whitespace-nowrap"
                  >
                    <div className="flex items-center justify-between gap-[8px]">
                      <div className="flex items-center gap-[6px] min-w-0">
                        {col.isPrimary && (
                          <Key className="w-[14px] h-[14px] text-amber-400 shrink-0" />
                        )}
                        {col.foreignKey && (
                          <Link className="w-[14px] h-[14px] text-primary shrink-0" />
                        )}
                        <span className="truncate">{col.name}</span>
                        {col.type !== "unknown" && (
                          <span
                            className="text-data-xs text-muted-foreground font-normal font-sans"
                            title={col.type}
                          >
                            ({shortColumnType(col.type)})
                          </span>
                        )}
                      </div>

                      <div className="text-muted-foreground shrink-0">
                        {isSorted ? (
                          sort?.direction === "ASC" ? (
                            <ArrowUp className="w-[14px] h-[14px] text-primary" />
                          ) : (
                            <ArrowDown className="w-[14px] h-[14px] text-primary" />
                          )
                        ) : null}
                      </div>
                    </div>
                  </th>
                );
              })}

              {rightSpan > 0 && (
                <th colSpan={rightSpan} className={HEADER_SPACER} />
              )}
            </tr>
          </thead>

          <tbody className="divide-y divide-border bg-background">
            {loading ? (
              <TableSkeletonRows
                rowHeight={rowHeight}
                columns={windowColumns}
                selectable={!rowsLocked}
                leftSpan={leftSpan}
                rightSpan={rightSpan}
              />
            ) : (
              <>
                {topSpacerHeight > 0 && (
                  <tr aria-hidden style={{ height: topSpacerHeight }}>
                    <td colSpan={dataColSpan} className={SPACER_CELL} />
                  </tr>
                )}

                {filteredRows.slice(dataRowStart, dataRowEnd).map((row, offset) => {
                  const rowPkVal = rowKeyOf(keyColumns, row);
                  const pkKey = rowKey(rowPkVal);
                  return (
                    <GridRow
                      rowStyle={rowStyle}
                      key={rowPkVal == null ? dataRowStart + offset : pkKey}
                      row={row}
                      keyColumns={keyColumns}
                      columns={visibleColumns}
                      colStart={colStart}
                      colEnd={colEnd}
                      readOnly={rowsLocked}
                      readOnlyColumns={lockedColumns}
                      isSelected={selectedPkSet.has(pkKey)}
                      isPendingDelete={pendingDeletePks.has(pkKey)}
                      rowPending={pendingByRow.get(pkKey)}
                      editing={
                        editingCell && rowKey(editingCell.rowPk) === pkKey
                          ? editingCell
                          : null
                      }
                      activeColumn={
                        activeCell && isPickedRow(activeCell, row, table.columns, rowKey)
                          ? activeCell.column
                          : null
                      }
                      isLinking={
                        fkSheetOpen && fkSheet !== null && rowKey(fkSheet.rowPk) === pkKey
                      }
                      actions={rowActions}
                      codec={cellCodec}
                    />
                  );
                })}

                {pendingModifications.inserts
                  .slice(insertRowStart, insertRowEnd)
                  .map((insert) => (
                  <tr
                    key={insert.tempId}
                    style={rowStyle}
                    className="bg-emerald-500/10"
                  >
                    {!rowsLocked && (
                      <td
                        style={rowStyle}
                        className="px-[12px] py-0 text-center border-r border-border"
                      >
                        <span
                          style={NEW_ROW_LABEL_STYLE}
                          className="inline-flex items-center gap-[2px] font-label font-bold uppercase tracking-wider text-emerald-400"
                        >
                          <Plus className="w-[12px] h-[12px]" />
                          {t("table.grid.newRow")}
                        </span>
                      </td>
                    )}
                    {leftSpan > 0 && (
                      <td colSpan={leftSpan} className={SPACER_CELL} />
                    )}
                    {windowColumns.map((col) => (
                      <td
                        key={col.name}
                        style={rowStyle}
                        className="px-[12px] py-0 border-r border-border whitespace-nowrap font-mono text-emerald-200"
                      >
                        {insert.data[col.name] === null ||
                        insert.data[col.name] === undefined ? (
                          <span className="text-muted-foreground italic">
                            NULL
                          </span>
                        ) : (
                          cellCodec.insertText(insert.data[col.name], t)
                        )}
                      </td>
                    ))}
                    {rightSpan > 0 && (
                      <td colSpan={rightSpan} className={SPACER_CELL} />
                    )}
                  </tr>
                ))}

                {bottomSpacerHeight > 0 && (
                  <tr aria-hidden style={{ height: bottomSpacerHeight }}>
                    <td colSpan={dataColSpan} className={SPACER_CELL} />
                  </tr>
                )}

                {filteredRows.length === 0 &&
                  pendingModifications.inserts.length === 0 && (
                    <tr>
                      <td
                        colSpan={dataColSpan}
                        className="py-[48px] text-center text-muted-foreground font-sans"
                      >
                        {isQuery
                          ? t("table.grid.queryEmpty")
                          : t("table.grid.noMatches")}
                      </td>
                    </tr>
                  )}
              </>
            )}
          </tbody>
        </table>
      </div>

      {!paged && (
        <div className="px-3 py-1.5 bg-card border-t border-border text-xs font-mono text-muted-foreground shrink-0">
          {rowCountLabel(rows.length, t, systemFormat)}
          {selectedRowPks.length > 0 &&
            ` (${t("lib.stats.footer.selected", {
              count: selectedRowPks.length,
              selected: String(selectedRowPks.length),
            })})`}
        </div>
      )}

      {paged && (
      <div className="px-3 py-1.5 bg-card border-t border-border text-xs font-mono text-muted-foreground flex items-center justify-between gap-3 shrink-0">
        <div className="min-w-0 truncate">
          {tableFooterRange(
            {
              rowCount: total,
              rangeStart,
              rangeEnd,
              selectedCount: selectedRowPks.length,
              emptyPage,
            },
            t,
            systemFormat,
          )}
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="flex items-center gap-1.5">
            <span className="text-[0.6875rem] font-label hidden sm:inline">{t("table.grid.rows")}</span>
            <Select
              size="sm"
              placement="top"
              className="w-[4.75rem]"
              value={String(pageSize)}
              options={pageSizeOptions}
              onChange={(value) => handlePageSizeChange(Number(value))}
              aria-label={t("table.grid.rowsPerPage")}
              disabled={loading}
            />
          </div>

          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => goToPage(1)}
              disabled={safePage <= 1 || loading}
              title={t("table.grid.firstPage")}
              aria-label={t("table.grid.firstPage")}
              className="p-1 rounded-md hover:bg-accent text-foreground disabled:opacity-30 disabled:pointer-events-none"
            >
              <ChevronsLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => goToPage(Math.max(1, safePage - 1))}
              disabled={safePage <= 1 || loading}
              title={t("table.grid.previousPage")}
              aria-label={t("table.grid.previousPage")}
              className="p-1 rounded-md hover:bg-accent text-foreground disabled:opacity-30 disabled:pointer-events-none"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="px-1.5 text-[0.6875rem] text-foreground tabular-nums whitespace-nowrap">
              {safePage} / {pageCount ?? "?"}
            </span>
            <button
              type="button"
              onClick={() => goToPage(safePage + 1)}
              disabled={!hasNext || loading}
              title={t("table.grid.nextPage")}
              aria-label={t("table.grid.nextPage")}
              className="p-1 rounded-md hover:bg-accent text-foreground disabled:opacity-30 disabled:pointer-events-none"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => goToPage(pageCount ?? safePage)}
              disabled={pageCount === null || safePage >= pageCount || loading}
              title={t("table.grid.lastPage")}
              aria-label={t("table.grid.lastPage")}
              className="p-1 rounded-md hover:bg-accent text-foreground disabled:opacity-30 disabled:pointer-events-none"
            >
              <ChevronsRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
      )}

      <InsertRowDrawer
        isOpen={insertOpen}
        table={insertTable ?? table}
        dialect={dialect}
        tables={tables}
        onClose={() => setInsertOpen(false)}
        onInsert={onInsertRow}
        onLookup={onLookup}
        statementFor={insertStatementFor}
        statementLabel={insertStatementLabel}
        extraFields={insertExtraFields}
        initialFields={insertFields ?? insertInitialFields}
        paradigm={paradigm}
        onWriteAsJson={
          onInsertAsJson
            ? (form) => {
                setInsertOpen(false);
                onInsertAsJson(form, insertCloneOf);
              }
            : undefined
        }
      />

      {fkSheet && (
        <ForeignKeySheet
          open={fkSheetOpen}
          referencedTable={fkSheet.target}
          targetColumn={fkSheet.column.foreignKey?.targetColumn ?? ""}
          sourceLabel={`${table.name}.${fkSheet.column.name}`}
          currentValue={fkSheet.currentValue}
          nullable={canSetNull(fkSheet.column, { isView: false, isPendingDelete: false })}
          dialect={dialect}
          onLookup={onLookup}
          onSelect={(value) => {
            handleCellEditSubmit(fkSheet.rowPk, fkSheet.column.name, fkSheet.oldValue, value);
            setFkSheetOpen(false);
          }}
          onSetNull={() => {
            onUpdateCell(fkSheet.rowPk, fkSheet.column.name, fkSheet.oldValue, null);
            setFkSheetOpen(false);
          }}
          onClose={() => setFkSheetOpen(false)}
        />
      )}

      <AnimatePresence>
      {fkFloater && (
        <ForeignKeyFloater
          key="fk-floater"
          anchor={fkFloater.anchor}
          targetTableName={fkFloater.targetTableName}
          targetColumn={fkFloater.targetColumn}
          value={fkFloater.value}
          loading={fkFloater.loading}
          error={fkFloater.error}
          table={fkFloater.table}
          row={fkFloater.row}
          onClose={closeFkFloater}
          onNavigate={(target) => {
            closeFkFloater();
            onOpenTable(
              target,
              foreignKeyGoToFilter(
                fkFloater.targetColumn,
                fkFloater.value,
              ),
            );
          }}
        />
      )}
      </AnimatePresence>

      <AnimatePresence>
      {contextMenu && (
        <ContextMenu
          key={`${contextMenu.x}:${contextMenu.y}`}
          x={contextMenu.x}
          y={contextMenu.y}
          items={contextMenuItems}
          onClose={closeContextMenu}
        />
      )}
      </AnimatePresence>

      <JsonModal
        isOpen={jsonModalState.isOpen}
        columnName={jsonModalState.columnName}
        initialValue={jsonModalState.value}
        readOnly={jsonReadOnly}
        format={cellCodec.json}
        pathExpressions={(path, container) =>
          engineMeta(dialect)?.pathExpressions({
            column: jsonModalState.columnName,
            nestedColumn: nestedColumns?.has(jsonModalState.columnName),
            path,
            container,
            jsonColumn: table.columns.some(
              (column) => column.name === jsonModalState.columnName && isJsonColumn(column),
            ),
          }) ?? []
        }
        onSave={(updatedJson) => {
          if (jsonReadOnly) return;
          if (cellCodec.equal(jsonModalState.value, updatedJson)) return;
          onUpdateCell(
            jsonModalState.rowPk,
            jsonModalState.columnName,
            jsonModalState.value,
            updatedJson,
          );
        }}
        onClose={() => setJsonModalState((prev) => ({ ...prev, isOpen: false }))}
      />
    </div>
  );
};

function TableSkeletonRows({
  rowHeight,
  columns,
  selectable,
  leftSpan,
  rightSpan,
}: {
  rowHeight: number;
  columns: ColumnDefinition[];
  selectable: boolean;
  leftSpan: number;
  rightSpan: number;
}) {
  return (
    <>
      {Array.from({ length: SKELETON_ROW_COUNT }, (_, row) => (
        <tr key={row} aria-hidden style={{ height: rowHeight + 2 }}>
          {selectable && (
            <td className="w-[40px] px-[12px] py-0 text-center border-r border-border">
              <span className="table-skeleton-bar inline-block h-[14px] w-[14px] rounded-[4px]" />
            </td>
          )}
          {leftSpan > 0 && <td colSpan={leftSpan} className={SPACER_CELL} />}
          {columns.map((col, colIdx) => (
            <td key={col.name} className="px-[12px] py-0 border-r border-border">
              <span
                className={`table-skeleton-bar inline-block h-[12px] max-w-full ${
                  SKELETON_BAR_WIDTHS[
                    (row + colIdx) % SKELETON_BAR_WIDTHS.length
                  ]
                }`}
              />
            </td>
          ))}
          {rightSpan > 0 && <td colSpan={rightSpan} className={SPACER_CELL} />}
        </tr>
      ))}
    </>
  );
}

function overlayPendingRow(
  row: Record<string, unknown>,
  rowPk: unknown,
  pending: PendingModifications,
  codec: CellCodec,
): Record<string, unknown> {
  const next = { ...row };
  const rowKey = codec.rowKey ?? rowKeyText;
  const key = rowKey(rowPk);
  for (const cell of pending.updates) {
    if (rowKey(cell.primaryKeyValue) !== key) continue;
    next[cell.columnName] = isSetColumnDefault(cell.newValue)
      ? null
      : cell.newValue;
  }
  return next;
}

function headerMenuItems(actions: {
  t: T;
  onSort: (direction: "ASC" | "DESC") => void;
  onHide: () => void;
}): ContextMenuItem[] {
  return [
    {
      id: "sort-asc",
      label: actions.t("table.grid.menu.sortAscending"),
      onSelect: () => actions.onSort("ASC"),
    },
    {
      id: "sort-desc",
      label: actions.t("table.grid.menu.sortDescending"),
      onSelect: () => actions.onSort("DESC"),
    },
    {
      id: "hide",
      label: actions.t("table.grid.menu.hideColumn"),
      onSelect: actions.onHide,
    },
  ];
}

function cellMenuItems(opts: {
  t: T;
  table: TableSchema;
  columnNames?: ReadonlyMap<string, string>;
  binaryColumns: ReadonlySet<string>;
  column: ColumnDefinition;
  displayValue: unknown;
  rowPk: unknown;
  row: Record<string, unknown>;
  isPendingDelete: boolean;
  locked: boolean;
  allowFilter: boolean;
  pendingModifications: PendingModifications;
  dialect: DatabaseDialect;
  codec: CellCodec;
  extraSetActions: CellSetAction[];
  onFilter: (column: string, op: CellFilterOp, value: unknown) => void;
  onSetValue: (value: unknown) => void;
  /** Set when the cell is an editable foreign key. */
  onChooseReferenced?: () => void;
  /** Set when the cell's value can be opened as JSON. */
  onOpenJson?: () => void;
  /** The grid takes menu commands, so their shortcuts work in it. */
  commandScope: boolean;
  onClone?: () => void;
  cloneDisabled: boolean;
}): ContextMenuItem[] {
  const ctx = {
    isView: Boolean(opts.table.isView) || opts.locked,
    isPendingDelete: opts.isPendingDelete,
  };
  const quoted = cellFilterHint(opts.displayValue, opts.codec);
  const numeric = opts.codec.isNumeric(opts.displayValue, opts.column);
  const exportRow = overlayPendingRow(
    opts.row,
    opts.rowPk,
    opts.pendingModifications,
    opts.codec,
  );
  const exportInput = {
    columns: opts.table.columns.map((column) => column.name),
    columnNames: opts.columnNames,
    binaryColumns: opts.binaryColumns,
    rows: [exportRow],
    tableName: opts.table.name,
    schema: opts.table.schema,
  };

  const filterItems: ContextMenuItem[] = [
    {
      id: "eq",
      label: opts.t("table.grid.menu.equals"),
      hint: quoted,
      onSelect: () =>
        opts.onFilter(opts.column.name, "equals", opts.displayValue),
    },
    {
      id: "neq",
      label: opts.t("table.grid.menu.notEquals"),
      hint: quoted,
      onSelect: () =>
        opts.onFilter(opts.column.name, "notEquals", opts.displayValue),
    },
    {
      id: "contains",
      label: opts.t("table.grid.menu.contains"),
      hint: quoted,
      disabled: opts.codec.isNull(opts.displayValue),
      onSelect: () =>
        opts.onFilter(opts.column.name, "contains", opts.displayValue),
    },
  ];
  if (numeric) {
    filterItems.push(
      {
        id: "gt",
        label: opts.t("table.grid.menu.greaterThan"),
        hint: quoted,
        onSelect: () =>
          opts.onFilter(opts.column.name, "gt", opts.displayValue),
      },
      {
        id: "lt",
        label: opts.t("table.grid.menu.lessThan"),
        hint: quoted,
        onSelect: () =>
          opts.onFilter(opts.column.name, "lt", opts.displayValue),
      },
    );
  }

  return [
    {
      id: "copy-cell",
      label: opts.t("table.grid.menu.copyCell"),
      onSelect: () => {
        void navigator.clipboard
          .writeText(opts.codec.clipboardText(opts.displayValue))
          .then(() => toast(opts.t("table.grid.copiedCell")))
          .catch(() => toast.error(opts.t("ui.copy.failed")));
      },
    },
    ...(opts.onChooseReferenced
      ? [
          {
            id: "choose-referenced",
            label: opts.t("table.grid.menu.chooseReferenced"),
            hint: shortcutLabel("edit.chooseReferencedRow"),
            onSelect: opts.onChooseReferenced,
          },
        ]
      : []),
    ...(opts.onOpenJson
      ? [
          {
            id: "open-json",
            label: opts.t("commands.edit.openJson"),
            hint: opts.commandScope ? shortcutLabel("edit.openJson") : undefined,
            onSelect: opts.onOpenJson,
          },
        ]
      : []),
    ...(opts.allowFilter
      ? [
          {
            id: "filter",
            label: opts.t("table.grid.menu.filterByColumn"),
            submenu: filterItems,
          },
        ]
      : []),
    {
      id: "set-as",
      label: opts.t("table.grid.menu.setAs"),
      disabled: ctx.isView || ctx.isPendingDelete,
      submenu: [
        {
          id: "empty",
          label: opts.t("table.grid.menu.setEmpty"),
          disabled:
            !canSetEmpty(ctx) ||
            opts.codec.allowsEmpty?.(opts.displayValue, opts.column) === false,
          onSelect: () => opts.onSetValue(""),
        },
        {
          id: "null",
          label: "NULL",
          disabled: !canSetNull(opts.column, ctx),
          onSelect: () => opts.onSetValue(null),
        },
        {
          id: "default",
          label: opts.t("table.grid.menu.setDefault"),
          disabled: !canSetDefault(opts.column, ctx),
          onSelect: () => opts.onSetValue(SET_COLUMN_DEFAULT),
        },
        ...opts.extraSetActions.map((entry) => ({
          id: entry.id,
          label: entry.label,
          disabled: !canMutateCell(ctx),
          onSelect: () => opts.onSetValue(entry.value),
        })),
      ],
    },
    ...(opts.onClone
      ? [
          {
            id: "clone-row",
            label: opts.t("table.grid.menu.cloneRow"),
            disabled: opts.cloneDisabled,
            onSelect: opts.onClone,
          },
        ]
      : []),
    {
      id: "copy-row",
      label: opts.t("table.grid.menu.copyRowAs"),
      submenu: DATA_EXPORT_FORMATS.map((format) => {
        const { icon: Icon, className } = FORMAT_ICONS[format.id];
        return {
          id: format.id,
          label: format.label,
          icon: <Icon className={`w-3.5 h-3.5 shrink-0 ${className}`} />,
          onSelect: () => {
            void copyExport(exportInput, format.id, opts.dialect)
              .then(() => toast(opts.t("table.grid.copiedAs", { format: format.label })))
              .catch((error: unknown) =>
                toast.error(
                  error instanceof MessageError ? error.text(opts.t) : opts.t("ui.copy.failed"),
                ),
              );
          },
        };
      }),
    },
  ];
}
