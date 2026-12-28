import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ErrorBoundary, PaneCrashFallback } from "./components/ErrorBoundary";
import { Navbar } from "./components/Navbar";
import { Sidebar } from "./components/Sidebar";
import { WorkspacePanes } from "./components/WorkspacePanes";
import { TableDataGrid } from "./components/TableView/TableDataGrid";
import { SqlEditorTab } from "./components/SqlEditor/SqlEditorTab";
import { InteractiveErd } from "./components/SchemaView/InteractiveErd";
import { CreateTableDesigner } from "./components/SchemaView/CreateTableDesigner";
import { TableSchemaDesigner } from "./components/SchemaView/TableSchemaDesigner";
import { RoutineDesigner } from "./components/RoutineView/RoutineDesigner";
import { DropRoutineModal } from "./components/RoutineView/DropRoutineModal";
import { ViewDesigner } from "./components/ViewDesigner/ViewDesigner";
import { ConfirmTableActionModal } from "./components/SchemaView/ConfirmTableActionModal";
import { DashboardContext } from "./components/PlatformView/Dashboard";
import { PlatformOverviewTab } from "./components/PlatformView/PlatformOverview";
import { DatabaseMetrics } from "./components/MetricsView/DatabaseMetrics";
import { CommandPalette } from "./components/CommandPalette";
import { ActivityLogDrawer } from "./components/ActivityLog/ActivityLogDrawer";
import { ImportDialog } from "./components/Import/ImportDialog";
import { ImportDropOverlay } from "./components/Import/ImportDropOverlay";
import { PendingChangesDrawer } from "./components/PendingChanges/PendingChangesDrawer";
import { ConnectionModal } from "./components/Modals/ConnectionModal";
import { SettingsPage } from "./components/Settings/SettingsPage";
import { ThemesSection } from "./components/Settings/ThemesSection";
import { useThemeEditing } from "./components/Settings/themes/useThemeEditing";
import { LanguageSection } from "./components/Settings/LanguageSection";
import { AccessibilitySection } from "./components/Settings/AccessibilitySection";
import { SecuritySection } from "./components/Settings/SecuritySection";
import { UpdatesSection } from "./components/Settings/UpdatesSection";
import { ShortcutsModal } from "./components/Modals/ShortcutsModal";
import { WhatsNewDrawer } from "./components/Modals/WhatsNewDrawer";
import type { ChangelogEntry } from "./lib/changelog";
import {
  getAppearance,
  toggleMode,
  updateAppearance,
} from "./lib/appearance/appearance";
import { keepViewInPlace } from "./lib/appearance/keepInPlace";
import {
  changeTextSize,
  findTheme,
  resetAppearance,
  resetTextSize,
  type AppearancePreferences,
} from "./lib/appearance/preferences";
import { workspaceFocusReturner } from "./lib/settings/dismiss";
import { SETTINGS_SECTIONS, type SettingsSectionId } from "./lib/settings/sections";
import { WorkspaceCoveredContext } from "./lib/settings/workspaceCovered";
import {
  decideWhatsNew,
  entriesForManualOpen,
  releaseHistory,
  loadLastSeenVersion,
  releasesBetween,
  saveLastSeenVersion,
} from "./lib/whatsNew";
import { ConnectionPicker } from "./components/ConnectionPicker";
import { Toaster } from "./components/ui/Toaster";
import {
  type DatabaseDialect,
  type PendingImport,
  DatabaseSchema,
  RoutineDefinition,
  CollectionSchema,
  CollectionValidator,
  TableSchema,
  WorkspaceTab,
  SavedQuery,
  ActivityLogItem,
  PendingModifications,
  FilterClause,
  SaveConnectionInput,
  ConnectionProfile,
  ConnectionFolder,
  WorkspaceState,
  AppSettings,
  QueryExecutionResult,
} from "./types";
import { ResizeHandles } from "./components/ResizeHandles";
import { DEFAULT_APP_SETTINGS, DEFAULT_PREVIEW_LIMIT } from "@db/shared";
import type { ImportFileInfo, Namespace } from "@db/shared";
import {
  connectionsConnect,
  connectionsDelete,
  connectionsDisconnect,
  connectionsList,
  connectionsMove,
  connectionsSave,
  collectionCreate,
  collectionIndexDrop,
  collectionSetValidator,
  connectionsTest,
  documentsApply,
  foldersDelete,
  foldersList,
  foldersSave,
  historyList,
  importPickFile,
  importRelease,
  queryExecute,
  queryPage,
  sqlStatementRanges,
  statementRisks,
  schemaRoutineSource,
  schemaSync,
  settingsGet,
  keychainAvailable,
  settingsSave,
  sshPickPrivateKey,
  tablePreview,
  workspaceLoad,
  workspaceSave,
  appUpdateChannel,
  type UpdateChannel,
} from "@db/core";
import {
  savedQueriesDelete,
  savedQueriesList,
  savedQueriesSave,
  savedQueriesUpdateTags,
} from "@db/storage";
import { Database, Loader2 } from "lucide-react";
import { invokeErrorMessage } from "./lib/invokeError";
import { createSettingsUpdater } from "./lib/appSettings";
import { MessageError } from "./lib/messageError";
import { SidebarResizeHandle } from "./components/ui/SidebarResizeHandle";
import {
  DEFAULT_SIDEBAR_WIDTH,
  readSidebarCollapsed,
  readSidebarWidth,
  writeSidebarCollapsed,
  writeSidebarWidth,
} from "./lib/sidebarLayout";
import { firstExecutionError } from "./lib/executionResult";
import { createApplyReport, type ApplyReport } from "./lib/applyReport";
import { overviewCache } from "./lib/platformOverview";
import { dashboardUrl } from "./lib/supabaseLinks";
import {
  appliedSummary,
  rowStatementResults,
  insertedRowResult,
  statementOutcome,
  type AppliedSummary,
} from "./lib/statementOutcome";
import {
  resolveRoutine,
  routineTabTitle,
  type RoutineTarget,
} from "./lib/routineTabs";
import { tabObjectKind } from "./lib/tabIcon";
import { tabTable } from "./lib/tabTable";
import {
  closableCollectionTabIds,
  newQueryTabType,
  openCollectionTab,
} from "./lib/document/documentTabs";
import {
  EMPTY_DOCUMENT_QUERY_STATE,
  type DocumentQueryState,
} from "./lib/document/documentResults";
import {
  DestructiveWarningModal,
  type DestructiveWarning,
} from "./components/Modals/DestructiveWarningModal";
import { SshHostKeyModal } from "./components/Modals/SshHostKeyModal";
import { useHostKeyCheck } from "./lib/useHostKeyCheck";
import { CollectionActionModal } from "./components/DocumentView/CollectionActionModal";
import { collectionDatabases } from "./lib/document/explorer";
import { CollectionView } from "./components/DocumentView/CollectionView";
import { CollectionStructure } from "./components/DocumentView/CollectionStructure";
import {
  applyDocumentSchemaChanges,
  withoutCollectionSchemaOps,
} from "./lib/document/collectionStructure";
import { collectionIndexesManageable } from "./lib/document/collectionView";
import {
  collectionTable,
  NO_FIELDS_SEEN,
} from "./lib/document/collectionTable";
import { documentValueLabel } from "./lib/document/documentPending";
import {
  documentChangePreview,
  documentScriptPreview,
} from "./lib/document/documentPlan";
import {
  documentApplyStatus,
  documentSchemaStep,
  runDocumentApply,
  stageCollectionAction,
  withoutDroppedCollections,
  type DocumentApplyResult,
} from "./lib/document/documentApply";
import { savedQueriesFor } from "./lib/savedQueries";
import { DocumentQueryTab } from "./components/DocumentView/DocumentQueryTab";
import { dialectModule, documentEngine, engineMeta } from "@db/database";
import { accessDdlFor, objectDdlFor, tableDdlFor } from "./lib/ddl/registry";
import { policyTarget } from "./lib/accessChanges";
import { planScript } from "./lib/ddl/types";
import {
  changeKey,
  changePart,
  countPendingChanges,
  emptyPending,
  flattenPending,
  hasPending,
  pendingConfirmForCommand,
  removeChange,
  rowStatementsForAll,
  sqlForChange,
  stageCellUpdate,
  stageRowDeletes,
  stageTableAction,
  unidentifiedRowTable,
  withoutApplied,
  type PendingChangeRef,
  type PendingConfirm,
  type TablePendingBundle,
} from "./lib/pendingChanges";
import {
  IMPORT_ECHO_LIMIT,
  committedBeforeFailure,
  committedNote,
  emptyDiscardsImport,
  unconfirmedImportNote,
  echoLimitFor,
  importStager,
  rowStatementCount,
  type CommittedChanges,
} from "./lib/pendingImport";
import {
  importedCounts,
  withImportedCounts,
  type ImportedCounts,
} from "./lib/import/importedCounts";
import { createFilePicker } from "./lib/import/importSession";
import {
  importBlockedReason,
  importTargetId,
  type ImportTarget,
} from "./lib/import/importTarget";
import {
  dropConnectionsPending,
  hasAnyPending,
  pendingForConnection,
  updateConnectionPending,
  type PendingByConnection,
  type PendingByTable,
} from "./lib/pendingByConnection";
import {
  applyAllScripts,
  dropConnectionsSchemaChanges,
  removeSchemaChange,
  schemaChangeScript,
  sendInOrder,
  routineChangeKey,
  stageSchemaChange,
  withoutAccessChanges,
  stagedFromPlan,
  viewChangeKey,
  type DocumentSchemaOp,
  type StagedSchemaChange,
} from "./lib/schemaQueue";
import {
  addTabToPane,
  collapseEmptyPane,
  focusedActiveTabId,
  nextLayoutId,
  paneById,
  removeTabFromPane,
  reorderPaneTabs,
  replacePane,
  resolveFocusedPaneId,
  resizeSplit,
  setPaneActiveTab,
  singlePane,
  splitPane,
  tabPaneId,
  type LayoutNode,
  type SplitDirection,
  type SplitSide,
} from "./lib/workspaceLayout";
import {
  cloneTabForSplit,
  closePaneTabs,
  newSplitTabId,
  renameTab,
  type CloseTabKind,
} from "./lib/tabPaneActions";
import { popReopenable, pushClosed, type ClosedTab } from "./lib/closedTabs";
import { adjacentTabId, nthTabId } from "./lib/tabNavigation";
import { defaultQuerySql, newQuerySql, nextUntitledQueryTitle } from "./lib/sqlQuery";
import { QUERY_PAGE_SIZE } from "./lib/queryPaging";
import {
  emptySqlTabState,
  pruneSqlTabState,
  type SqlTabState,
} from "./lib/sqlTabState";
import {
  forgetTabFormState,
  pruneTabFormState,
  savedObjectTabIds,
} from "./lib/tabFormState";
import {
  cachedPage as cachedTablePage,
  createStaleTables,
  loadedElsewhere,
  loadFailureToShow,
  tablesLoadedFrom,
  withoutTables,
  type TableLoadFailure,
} from "./lib/tableCache";
import { TableLoadError } from "./components/TableView/TableLoadError";
import {
  dropConnectionTabs,
  mergeConnectionTabs,
  restoreConnectionTabs,
} from "./lib/connectionWorkspace";
import { refreshConnectionSchemas } from "./lib/refreshSchemas";
import {
  createSchemaSyncQueue,
  mergeExplorerTags,
  SCHEMA_CHECK_INTERVAL_MS,
  createSchemaGuard,
} from "./lib/schemaSync";
import { shouldConnectAfterSave } from "./lib/connectionForm";
import {
  createWorkspaceGuard,
  loadStartup,
  type StartupLoadError,
} from "./lib/startupLoad";
import { toast } from "./lib/toast";
import { createConnectionSessions, type SessionHold } from "./lib/connectionSessions";
import {
  pointsElsewhere,
  reachedProfile,
  unloadedByMove,
  withOpenedAddress,
} from "./lib/connectionTarget";
import { connectionCheck, createRunQuestions, mayRun } from "./lib/destructiveWarning";
import { activeFilters, filtersKey } from "./lib/tableFilters";
import type { LoadedPage } from "./lib/tablePaging";
import { deriveCommandContext } from "./lib/commands/appContext";
import {
  designerSchemas,
  isStructureLocked,
  rowsReadOnlyReason,
} from "./lib/schemaScope";
import { useAppMenu } from "./lib/commands/useAppMenu";
import { useI18n } from "./i18n";
import { buildMenuModel } from "./lib/commands/menuModel";
import { isCommandAvailable } from "./lib/commands/registry";
import { adaptMenuModel } from "./lib/commands/platformAdapter";
import { currentPlatform } from "./lib/commands/shortcutLabel";
import { cheatSheetRows } from "./lib/commands/shortcutsCheatSheet";
import { EXTERNAL_LINKS, type ExternalLinkId } from "./lib/externalLinks";
import { getVersion } from "@tauri-apps/api/app";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  IDLE_UPDATE_STATUS,
  UPDATE_CHECK_INTERVAL_MS,
  canAutoCheck,
  canRestartToUpdate,
  checkOptions,
  manualCheckBlocked,
  resolveUpdateChannel,
  manualCheckFeedback,
  canStartUpdateCheck,
  shouldShowUpdateBanner,
  statusAfterCheck,
  supersedesDownloaded,
  statusAfterCheckError,
  statusAfterDownloadComplete,
  statusAfterDownloadEvent,
  statusAfterDownloadFailure,
  statusAfterInstallFailure,
  type AppUpdateStatus,
} from "./lib/appUpdate";
import { UpdateBanner } from "./components/UpdateBanner";
import { AnimatePresence, MotionConfig } from "motion/react";
import { OverlayPresence } from "./components/ui/OverlayPresence";
import { useMotionPreference } from "./lib/motionPreference";

const ROOT_PANE_ID = "pane_root";
const pickImportFile = createFilePicker({ pick: importPickFile, release: importRelease });
// Lets the workspace paint before the drawer slides in after an update.
const WHATS_NEW_DELAY_MS = 700;


// Loaded on demand so launch does not parse every release's notes.
async function loadChangelog(): Promise<ChangelogEntry[]> {
  return (await import("./lib/changelog.data")).CHANGELOG;
}
const EMPTY_WORKSPACE: WorkspaceState = {
  tabs: [],
  activeTabId: null,
  currentConnectionId: null,
  activeTabByConnection: {},
};

function safeLocalStorage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

const updateSettings = createSettingsUpdater(settingsGet, settingsSave);

export default function App() {
  const { t, rich } = useI18n();
  // For callbacks whose identity must not change with the language (timers, effects).
  const tRef = useRef(t);
  tRef.current = t;
  const [profiles, setProfiles] = useState<ConnectionProfile[]>([]);
  const [folders, setFolders] = useState<ConnectionFolder[]>([]);
  const [databases, setDatabases] = useState<DatabaseSchema[]>([]);
  const [currentDbId, setCurrentDbId] = useState<string | null>(null);
  const [tabs, setTabs] = useState<WorkspaceTab[]>([]);
  const [layout, setLayout] = useState<LayoutNode>(() =>
    singlePane([], "", ROOT_PANE_ID),
  );
  const [focusedPaneId, setFocusedPaneId] = useState(ROOT_PANE_ID);
  /** Recently closed tabs (newest last) for Reopen Closed Tab. */
  const [closedTabs, setClosedTabs] = useState<ClosedTab[]>([]);
  const [savedQueries, setSavedQueries] = useState<SavedQuery[]>([]);
  const [activityLogs, setActivityLogs] = useState<ActivityLogItem[]>([]);
  const [tableRows, setTableRows] = useState<
    Record<string, Record<string, unknown>[]>
  >({});
  /** Rows matching each table's active filters; absent while the table is unfiltered. */
  const [tableMatches, setTableMatches] = useState<
    Record<string, number | undefined>
  >({});
  /** Why the latest load of a table failed, cleared when the next one starts. */
  const [tableFailures, setTableFailures] = useState<
    Record<string, TableLoadFailure>
  >({});
  /** Staged row changes and table actions, for every connection; see pendingByTable. */
  const [pendingByConnection, setPendingByConnection] =
    useState<PendingByConnection>({});
  /** Staged schema edits and deletes, for every connection; see currentSchemaChanges. */
  const [schemaQueue, setSchemaQueue] = useState<StagedSchemaChange[]>([]);
  const [sqlTabStates, setSqlTabStates] = useState<Record<string, SqlTabState>>(
    {},
  );
  const [documentQueryStates, setDocumentQueryStates] = useState<
    Record<string, DocumentQueryState>
  >({});
  // Bumped per table when its rows change, so open query results can refresh themselves.
  const [dataRevisions, setDataRevisions] = useState<Record<string, number>>(
    {},
  );
  /** Bumped on a manual refresh, a reconnect and after an applied change. */
  const [overviewRevision, setOverviewRevision] = useState(0);
  const reloadOverview = () => setOverviewRevision((n) => n + 1);
  const [bootstrapped, setBootstrapped] = useState(false);
  const [loadError, setLoadError] = useState<StartupLoadError | null>(null);
  const [isRetryingLoad, setIsRetryingLoad] = useState(false);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [connectError, setConnectError] = useState<string | null>(null);

  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(() =>
    readSidebarWidth(safeLocalStorage()),
  );
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() =>
    readSidebarCollapsed(safeLocalStorage()),
  );
  const [sidebarResizing, setSidebarResizing] = useState(false);
  const [isActivityLogOpen, setIsActivityLogOpen] = useState(false);
  const [isPendingChangesOpen, setIsPendingChangesOpen] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(
    null,
  );
  const [importRequest, setImportRequest] = useState<{
    connectionId: string;
    dialect: DatabaseDialect;
    target: ImportTarget;
    file: ImportFileInfo;
  } | null>(null);
  const [isConnectionModalOpen, setIsConnectionModalOpen] = useState(false);
  const [switcherRequest, setSwitcherRequest] = useState(0);
  const [settingsSection, setSettingsSection] =
    useState<SettingsSectionId | null>(null);
  const [lastSettingsSection, setLastSettingsSection] =
    useState<SettingsSectionId>(SETTINGS_SECTIONS[0].id);
  const isSettingsOpen = settingsSection !== null;
  const themeEditing = useThemeEditing();
  const closeThemeEditor = themeEditing.close;
  const closeSettings = useCallback(() => {
    setSettingsSection(null);
    closeThemeEditor();
  }, [closeThemeEditor]);
  const settingsScrollerRef = useRef<HTMLDivElement>(null);
  /**
   * Kept while the workspace is in use: when Settings opens from the palette or the navbar, the
   * focus has already left the workspace.
   */
  const returnFocusRef = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    if (!isSettingsOpen) returnFocusRef.current?.();
  }, [isSettingsOpen]);
  const [isKeychainAvailable, setIsKeychainAvailable] = useState<
    boolean | null
  >(null);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const closeShortcuts = useCallback(() => setIsShortcutsOpen(false), []);
  const [whatsNew, setWhatsNew] = useState<{
    isOpen: boolean;
    entries: ChangelogEntry[];
    since: string | null;
  }>({ isOpen: false, entries: [], since: null });
  const closeWhatsNew = useCallback(
    () => setWhatsNew((current) => ({ ...current, isOpen: false })),
    [],
  );
  const runningVersionRef = useRef<string | null>(null);
  const openWhatsNew = useCallback(() => {
    void loadChangelog()
      .then((changelog) =>
        setWhatsNew({
          isOpen: true,
          entries: releaseHistory(changelog, runningVersionRef.current),
          since: null,
        }),
      )
      .catch(() => undefined);
  }, []);
  const shortcutGroups = useMemo(() => {
    const platform = currentPlatform();
    return cheatSheetRows(adaptMenuModel(buildMenuModel(t), platform, t), platform, t);
  }, [t]);
  const {
    preference: motionPreference,
    reduced: reducedMotion,
    setPreference: setMotionPreference,
  } = useMotionPreference();

  useEffect(() => {
    const root = document.documentElement;
    if (reducedMotion) root.dataset.motion = "reduced";
    else delete root.dataset.motion;
  }, [reducedMotion]);
  const [appSettings, setAppSettings] =
    useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [appVersion, setAppVersion] = useState("0.1.0");
  const [updateStatus, setUpdateStatus] =
    useState<AppUpdateStatus>(IDLE_UPDATE_STATUS);
  const [dismissedUpdateVersion, setDismissedUpdateVersion] = useState<
    string | null
  >(null);
  const updateStatusRef = useRef<AppUpdateStatus>(IDLE_UPDATE_STATUS);
  const pendingUpdateRef = useRef<Update | null>(null);
  const updateChannelRef = useRef<Promise<UpdateChannel> | null>(null);
  const [editingProfile, setEditingProfile] =
    useState<ConnectionProfile | null>(null);
  const [defaultFolderId, setDefaultFolderId] = useState<string | null>(null);
  const [applyingChangeKey, setApplyingChangeKey] = useState<string | null>(
    null,
  );
  const [applyingAllChanges, setApplyingAllChanges] = useState(false);
  const [pendingStatus, setPendingOutcome] = useState<AppliedSummary | null>(
    null,
  );
  const setPendingStatus = (status: string | AppliedSummary | null) =>
    setPendingOutcome(
      typeof status === "string" ? { message: status, tone: "success" } : status,
    );
  const [pendingError, setPendingError] = useState<string | null>(null);
  const [routineToDrop, setRoutineToDrop] = useState<RoutineDefinition | null>(
    null,
  );
  const [collectionActionConfirm, setCollectionActionConfirm] = useState<{
    collection: CollectionSchema;
    action: "truncate" | "drop";
  } | null>(null);
  const [tableActionConfirm, setTableActionConfirm] = useState<{
    table: TableSchema;
    action: "truncate" | "drop";
  } | null>(null);

  const [runWarning, setRunWarning] = useState<DestructiveWarning | null>(null);
  const [runQuestions] = useState(() => createRunQuestions(setRunWarning));
  const cancelRun = useCallback(() => runQuestions.answer(false), [runQuestions]);
  const {
    question: hostKeyQuestion,
    check: checkingHostKey,
    trust: trustHostKey,
    refuse: refuseHostKey,
  } = useHostKeyCheck();

  const workspaceGuard = useRef(createWorkspaceGuard(workspaceSave));
  const workspaceRef = useRef<WorkspaceState | null>(null);
  /** Page each table's rows were last fetched for, so a reopened tab can reuse them. */
  const tableFetchRef = useRef<
    Record<
      string,
      {
        limit: number;
        offset: number;
        connectionId: string;
        filters: FilterClause[];
      }
    >
  >({});
  /** The page each entry of `tableRows` came from; `tableFetchRef` already names the next one while it loads. */
  const loadedPagesRef = useRef<Record<string, LoadedPage>>({});
  const tableRevisionRef = useRef<Record<string, number>>({});
  const tableLoadInflight = useRef<Record<string, number>>({});
  /** Latest load per table, so a slow earlier response can't overwrite a newer one. */
  const tableLoadSeq = useRef<Record<string, number>>({});
  const fingerprintByConnection = useRef<Record<string, string>>({});
  const [sessions] = useState(createConnectionSessions);
  /** A move took the open tabs off screen; they come back from the workspace. */
  const unloadedRef = useRef(false);
  const staleTablesRef = useRef(createStaleTables());
  /** An apply may have emptied some of it since a reconnect was asked for. */
  const stagedRef = useRef({ pendingByConnection, schemaQueue });
  stagedRef.current = { pendingByConnection, schemaQueue };
  const profilesRef = useRef(profiles);
  profilesRef.current = profiles;
  /** Bumped when a connection reaches another database, so open grids drop their old rows. */
  const [dataEpoch, setDataEpoch] = useState(0);
  const currentDbIdRef = useRef<string | null>(null);
  const [tableLoading, setTableLoading] = useState<Record<string, boolean>>({});

  currentDbIdRef.current = currentDbId;
  updateStatusRef.current = updateStatus;

  const currentDatabase = currentDbId
    ? databases.find((d) => d.id === currentDbId) || null
    : null;
  const relationalConnection = currentDatabase
    ? engineMeta(currentDatabase.dialect)?.paradigm === "relational"
    : false;
  const documentConnection = currentDatabase
    ? engineMeta(currentDatabase.dialect)?.paradigm === "document"
    : false;
  const pendingByTable = pendingForConnection(
    pendingByConnection,
    currentDatabase?.id,
  );
  // Bound to the connection open at this render, so an apply that outlives a
  // connection switch still updates the connection it ran on.
  const setPendingByTable = (
    update: (pending: PendingByTable) => PendingByTable,
  ) =>
    setPendingByConnection((prev) =>
      updateConnectionPending(prev, currentDatabase?.id, update),
    );
  const dropStagedChanges = (connectionIds: string[]) => {
    setPendingByConnection((prev) =>
      dropConnectionsPending(prev, connectionIds),
    );
    setSchemaQueue((prev) => dropConnectionsSchemaChanges(prev, connectionIds));
  };
  // Pending Changes reads a collection's bundle through the same table shape as the grid.
  const pendingTables: TableSchema[] = documentConnection
    ? (currentDatabase?.collections ?? []).map(
        (collection) =>
          collectionTable(collection, NO_FIELDS_SEEN, [], null).table,
      )
    : currentDatabase?.tables || [];

  const activePaneId = resolveFocusedPaneId(layout, focusedPaneId);
  const activeTabId = focusedActiveTabId(layout, activePaneId);
  const activeTab = tabs.find((t) => t.id === activeTabId) || tabs[0];

  const forgetTableRows = useCallback((tableIds: string[]) => {
    for (const tableId of tableIds) delete loadedPagesRef.current[tableId];
    setTableRows((prev) => withoutTables(prev, tableIds));
    setTableMatches((prev) => withoutTables(prev, tableIds));
  }, []);

  const loadTableRows = useCallback(
    async (
      table: TableSchema,
      limit: number,
      offset: number,
      filters: FilterClause[] = [],
    ) => {
      if (!currentDatabase) return;
      const applied = activeFilters(filters);
      const connectionId = currentDatabase.id;
      if (loadedElsewhere(tableFetchRef.current[table.id], connectionId))
        forgetTableRows([table.id]);
      setTableFailures((prev) => withoutTables(prev, [table.id]));
      const fail = (message: string) => {
        toast(message, "error");
        // The rows on screen stay, so the next refresh must load their page and not the failed one.
        const shown = loadedPagesRef.current[table.id];
        if (shown && filtersKey(activeFilters(shown.filters)) === filtersKey(applied)) {
          const { limit, offset, filters } = shown;
          tableFetchRef.current[table.id] = { limit, offset, filters, connectionId };
        }
        setTableFailures((prev) => ({
          ...prev,
          [table.id]: { connectionId, message },
        }));
      };
      tableFetchRef.current[table.id] = {
        limit,
        offset,
        connectionId: currentDatabase.id,
        filters,
      };
      const seq = (tableLoadSeq.current[table.id] ?? 0) + 1;
      tableLoadSeq.current[table.id] = seq;
      tableLoadInflight.current[table.id] =
        (tableLoadInflight.current[table.id] ?? 0) + 1;
      setTableLoading((prev) => ({ ...prev, [table.id]: true }));
      try {
        const res = await tablePreview({
          connectionId: currentDatabase.id,
          schema: table.schema,
          table: table.name,
          limit,
          offset,
          ...(applied.length > 0
            ? {
                filters: applied.map(({ column, operator, value }) => ({
                  column,
                  operator,
                  value,
                })),
              }
            : {}),
        });
        if (tableLoadSeq.current[table.id] !== seq) return;
        if (res.error) {
          fail(res.error);
          return;
        }
        const loaded = (res.rows || []) as Record<string, unknown>[];
        loadedPagesRef.current[table.id] = {
          limit,
          offset,
          filters,
          rowCount: loaded.length,
          revision: tableRevisionRef.current[table.id] ?? 0,
        };
        setTableRows((prev) => ({ ...prev, [table.id]: loaded }));
        setTableMatches((prev) => ({
          ...prev,
          [table.id]:
            applied.length > 0 ? (res.totalRows ?? undefined) : undefined,
        }));
      } catch (err) {
        if (tableLoadSeq.current[table.id] !== seq) return;
        fail(invokeErrorMessage(err, undefined, t));
      } finally {
        const remaining = (tableLoadInflight.current[table.id] ?? 1) - 1;
        tableLoadInflight.current[table.id] = remaining;
        if (remaining <= 0) {
          setTableLoading((prev) => ({ ...prev, [table.id]: false }));
        }
      }
    },
    [currentDatabase, forgetTableRows, t],
  );

  const refreshTableRows = useCallback(
    async (table: TableSchema) => {
      tableRevisionRef.current[table.id] =
        (tableRevisionRef.current[table.id] ?? 0) + 1;
      const params = tableFetchRef.current[table.id] || {
        limit: DEFAULT_PREVIEW_LIMIT,
        offset: 0,
        filters: [],
      };
      await loadTableRows(table, params.limit, params.offset, params.filters);
    },
    [loadTableRows],
  );

  const refreshHistory = useCallback(async () => {
    try {
      setActivityLogs(await historyList());
    } catch {
      /* history is best-effort */
    }
  }, []);

  const [schemaGuard] = useState(createSchemaGuard);
  const applySyncedSchema = useCallback(
    (synced: DatabaseSchema) => {
      const schema = withOpenedAddress(
        synced,
        sessions.profile(synced.id),
        profilesRef.current.find((profile) => profile.id === synced.id),
      );
      setDatabases((prev) => {
        const previous = prev.find((d) => d.id === schema.id);
        const merged = mergeExplorerTags(previous, schema);
        return [...prev.filter((d) => d.id !== schema.id), merged];
      });
    },
    [sessions],
  );

  const loadSchema = useCallback(
    async (connectionId: string) => {
      const { answer: result, stale } = await schemaGuard.ask(connectionId, () =>
        schemaSync({
          connectionId,
          lastFingerprint:
            fingerprintByConnection.current[connectionId] ?? null,
          force: true,
        }),
      );
      if (!result.schema) {
        throw new MessageError("app.errors.schemaEmpty");
      }
      if (!stale) {
        fingerprintByConnection.current[connectionId] = result.fingerprint;
        applySyncedSchema(result.schema);
      }
      return result.schema;
    },
    [applySyncedSchema, schemaGuard],
  );

  const checkSchemaFreshness = useCallback(
    async (connectionId: string) => {
      const { answer: result, stale } = await schemaGuard.ask(connectionId, () =>
        schemaSync({
          connectionId,
          lastFingerprint:
            fingerprintByConnection.current[connectionId] ?? null,
          force: false,
        }),
      );
      if (stale) return;
      fingerprintByConnection.current[connectionId] = result.fingerprint;
      if (result.schema) applySyncedSchema(result.schema);
    },
    [applySyncedSchema, schemaGuard],
  );

  const enqueueSchemaCheck = useMemo(
    () =>
      createSchemaSyncQueue(async () => {
        const id = currentDbIdRef.current;
        if (!id) return;
        try {
          await checkSchemaFreshness(id);
        } catch {
          /* background freshness is best-effort */
        }
      }),
    [checkSchemaFreshness],
  );

  const loadSavedState = useCallback(async (isCancelled: () => boolean) => {
    const { values, errors } = await loadStartup({
      workspace: workspaceLoad,
      connections: connectionsList,
      folders: foldersList,
      savedQueries: savedQueriesList,
      history: historyList,
      settings: settingsGet,
    });
    if (isCancelled()) return;
    const guard = workspaceGuard.current;
    if (values.workspace) {
      workspaceRef.current =
        guard.adopt(values.workspace, workspaceRef.current) ??
        workspaceRef.current;
    }
    if (values.connections) setProfiles(values.connections);
    if (values.folders) setFolders(values.folders);
    if (values.savedQueries) setSavedQueries(values.savedQueries);
    if (values.history) setActivityLogs(values.history);
    if (values.settings) setAppSettings(values.settings);

    const fallback = tRef.current("app.errors.workspaceLoadFailed");
    const failures = Object.values(errors);
    const failed = failures.length > 0 || !guard.loaded;
    setLoadError(
      failed
        ? {
            message: invokeErrorMessage(
              errors.workspace ?? failures[0],
              fallback,
              tRef.current,
            ),
            tabsNotSaved: !guard.loaded,
          }
        : null,
    );
  }, []);

  useEffect(() => {
    let cancelled = false;
    void loadSavedState(() => cancelled).then(() => {
      if (!cancelled) setBootstrapped(true);
    });
    return () => {
      cancelled = true;
    };
  }, [loadSavedState]);

  const retryLoad = async () => {
    setIsRetryingLoad(true);
    await loadSavedState(() => false);
    setIsRetryingLoad(false);
  };

  const downloadAppUpdate = useCallback(async (update: Update) => {
    try {
      await update.download((event) => {
        setUpdateStatus((current) => statusAfterDownloadEvent(current, event));
      });
      setUpdateStatus(statusAfterDownloadComplete);
      return true;
    } catch (error: unknown) {
      console.error("Update download failed", error);
      setUpdateStatus(statusAfterDownloadFailure(error, tRef.current));
      return false;
    }
  }, []);

  const getUpdateChannel = useCallback((): Promise<UpdateChannel> => {
    updateChannelRef.current ??= resolveUpdateChannel(appUpdateChannel);
    return updateChannelRef.current;
  }, []);

  const checkForAppUpdate =
    useCallback(async (): Promise<AppUpdateStatus | null> => {
      const channel = await getUpdateChannel();
      if (!canAutoCheck(channel)) return null;
      if (!canStartUpdateCheck(updateStatusRef.current)) return null;
      // A downloaded update stays ready while we look for a newer release.
      const waiting = updateStatusRef.current;
      const quiet = waiting.phase === "ready";
      if (!quiet) setUpdateStatus({ phase: "checking" });
      try {
        const update = await check(checkOptions(channel));
        if (quiet) {
          if (!supersedesDownloaded(waiting, update) || !update) return null;
        } else if (!update) {
          pendingUpdateRef.current = null;
          const next = statusAfterCheck(null);
          setUpdateStatus(next);
          return next;
        }
        pendingUpdateRef.current = update;
        setUpdateStatus(
          statusAfterCheck({ version: update.version, body: update.body }),
        );
        await downloadAppUpdate(update);
        return null;
      } catch (error: unknown) {
        console.error("Update check failed", error);
        if (quiet) return null;
        const next = statusAfterCheckError(error, tRef.current);
        setUpdateStatus(next);
        return next;
      }
    }, [downloadAppUpdate, getUpdateChannel]);

  const checkForAppUpdateManually = useCallback(async () => {
    const blocked = manualCheckBlocked(await getUpdateChannel(), tRef.current);
    if (blocked) {
      toast(blocked.message, blocked.kind);
      return;
    }
    const result = await checkForAppUpdate();
    const feedback = result ? manualCheckFeedback(result, appVersion, tRef.current) : null;
    if (feedback) toast(feedback.message, feedback.kind);
  }, [appVersion, checkForAppUpdate, getUpdateChannel]);

  const restartToUpdate = useCallback(async () => {
    let update = pendingUpdateRef.current;
    const waiting = updateStatusRef.current;
    if (!canRestartToUpdate(waiting) || !update) return;
    setUpdateStatus({ phase: "installing" });
    try {
      // Releases may have shipped since the download; install the newest.
      const channel = await getUpdateChannel();
      const newer = await check(checkOptions(channel)).catch(() => null);
      if (newer && supersedesDownloaded(waiting, newer)) {
        pendingUpdateRef.current = newer;
        setUpdateStatus(
          statusAfterCheck({ version: newer.version, body: newer.body }),
        );
        if (!(await downloadAppUpdate(newer))) return;
        update = newer;
      }
      await update.install();
      await relaunch();
    } catch (error: unknown) {
      console.error("Update install failed", error);
      setUpdateStatus(statusAfterInstallFailure(error, tRef.current));
    }
  }, [downloadAppUpdate, getUpdateChannel]);

  useEffect(() => {
    if (!bootstrapped) return;
    void getVersion()
      .then(setAppVersion)
      .catch(() => undefined);
    void checkForAppUpdate();
    const timer = window.setInterval(() => {
      void checkForAppUpdate();
    }, UPDATE_CHECK_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [bootstrapped, checkForAppUpdate]);

  useEffect(() => {
    if (!bootstrapped) return;
    let cancelled = false;
    let timer: number | undefined;
    const hasExistingWorkspace =
      profiles.length > 0 || (workspaceRef.current?.tabs.length ?? 0) > 0;
    void (async () => {
      const current = await getVersion();
      runningVersionRef.current = current;
      const decision = decideWhatsNew({
        lastSeen: loadLastSeenVersion(),
        current,
        hasExistingWorkspace,
      });
      if (!decision.show) {
        if (decision.record) saveLastSeenVersion(decision.record);
        return;
      }
      const changelog = await loadChangelog();
      const entries = decision.since
        ? releasesBetween(changelog, decision.since, current)
        : entriesForManualOpen(changelog, current).filter(
            (e) => e.version === current,
          );
      if (cancelled) return;
      if (entries.length === 0) {
        saveLastSeenVersion(decision.record);
        return;
      }
      // Recorded only once shown, so a cancelled run (StrictMode remount) does not swallow it.
      timer = window.setTimeout(() => {
        saveLastSeenVersion(decision.record);
        setWhatsNew({ isOpen: true, entries, since: decision.since });
      }, WHATS_NEW_DELAY_MS);
    })().catch(() => {
      // getVersion throws outside Tauri; a missing changelog just means no drawer.
    });
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // Once per launch, after the saved workspace has loaded.
  }, [bootstrapped]);

  useEffect(() => {
    if (!bootstrapped) return;
    const stored = workspaceRef.current ?? EMPTY_WORKSPACE;
    const next: WorkspaceState = currentDbId
      ? {
          ...mergeConnectionTabs(
            stored,
            currentDbId,
            tabs,
            activeTabId || null,
          ),
          activeTabId: activeTabId || null,
          currentConnectionId: currentDbId,
        }
      : { ...stored, currentConnectionId: null };
    workspaceRef.current = next;
    // Scheduled now, this save could run after a retry and replace the tabs it recovered.
    if (!workspaceGuard.current.loaded) return;
    const handle = window.setTimeout(() => {
      workspaceGuard.current.save(next).catch(() => undefined);
    }, 400);
    return () => window.clearTimeout(handle);
  }, [bootstrapped, tabs, activeTabId, currentDbId, layout, focusedPaneId]);

  useEffect(() => {
    if (!currentDbId) return;
    const run = () => {
      if (document.visibilityState !== "visible") return;
      void enqueueSchemaCheck();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") run();
    };
    document.addEventListener("visibilitychange", onVisibility);
    const timer = window.setInterval(run, SCHEMA_CHECK_INTERVAL_MS);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearInterval(timer);
    };
  }, [currentDbId, enqueueSchemaCheck]);

  const refreshActiveTable = () => {
    const tab = tabs.find((t) => t.id === activeTabId);
    if (tab?.type === "platform_overview") {
      reloadOverview();
      return;
    }
    if (!tab || tab.type !== "table_data" || !currentDatabase) return;
    const table = tabTable(currentDatabase.tables, tab);
    if (!table) return;
    if ((tableLoadInflight.current[table.id] ?? 0) > 0) return;
    void refreshTableRows(table);
  };

  const currentSchemaChanges = useMemo(
    () =>
      schemaQueue.filter(
        (change) => change.connectionId === currentDatabase?.id,
      ),
    [schemaQueue, currentDatabase?.id],
  );

  const stagedKeys = useMemo(
    () => new Set(currentSchemaChanges.map((change) => change.key)),
    [currentSchemaChanges],
  );

  const pendingCount = useMemo(
    () => countPendingChanges(pendingByTable) + currentSchemaChanges.length,
    [pendingByTable, currentSchemaChanges.length],
  );

  useEffect(() => {
    setTabs((prev) => {
      let changed = false;
      const next = prev.map((tab) => {
        if (tab.type !== "table_data" || !tab.tableId) return tab;
        const flag = hasPending(pendingByTable[tab.tableId] || emptyPending());
        if (tab.hasUncommittedChanges === flag) return tab;
        changed = true;
        return { ...tab, hasUncommittedChanges: flag };
      });
      return changed ? next : prev;
    });
  }, [pendingByTable, currentDbId]);

  useEffect(() => {
    // An open confirmation names an object on the connection being left.
    setIsPendingChangesOpen(false);
    setImportRequest(null);
    setTableActionConfirm(null);
    setCollectionActionConfirm(null);
    setRoutineToDrop(null);
    setNewBucketRequested(false);
  }, [currentDbId]);

  useEffect(() => {
    // A warning stays until the next action: the user has to read it.
    if (pendingStatus?.tone !== "success") return;
    const timeout = window.setTimeout(() => setPendingOutcome(null), 3200);
    return () => window.clearTimeout(timeout);
  }, [pendingStatus]);

  const findTable = (tableId?: string): TableSchema | undefined =>
    tableId
      ? currentDatabase?.tables.find((t) => t.id === tableId)
      : undefined;

  const paneTab = (paneId: string, tabId: string) => {
    const pane = paneById(layout, paneId);
    if (!pane?.tabIds.includes(tabId)) return undefined;
    return tabs.find((tab) => tab.id === tabId);
  };

  /** Focuses a pane that was asked to show a tab, which Settings would hide. */
  const showPane = (paneId: string) => {
    closeSettings();
    setFocusedPaneId(paneId);
  };

  const openTabInPane = (paneId: string, tab: WorkspaceTab) => {
    const targetId = resolveFocusedPaneId(layout, paneId);
    setTabs((prev) => [...prev, tab]);
    setLayout((prev) => addTabToPane(prev, targetId, tab.id));
    showPane(targetId);
  };

  const revealTabInPane = (
    paneId: string,
    match: (tab: WorkspaceTab) => boolean,
    create: () => WorkspaceTab,
  ) => {
    const pane = paneById(layout, paneId);
    const existing = pane
      ? pane.tabIds
          .map((id) => tabs.find((tab) => tab.id === id))
          .find((tab): tab is WorkspaceTab => Boolean(tab && match(tab)))
      : undefined;
    if (existing) {
      setLayout(setPaneActiveTab(layout, paneId, existing.id));
      showPane(paneId);
      return;
    }
    openTabInPane(paneId, create());
  };

  /** The filter a table tab was asked to show; its grid applies it once and clears it. */
  const [tableFilterRequest, setTableFilterRequest] = useState<{
    tableId: string;
    filter: FilterClause;
  } | null>(null);
  const clearTableFilterRequest = useCallback(
    () => setTableFilterRequest(null),
    [],
  );

  const handleSelectTableData = (table: TableSchema, filter?: FilterClause) => {
    if (filter) setTableFilterRequest({ tableId: table.id, filter });
    revealTabInPane(
      activePaneId,
      (tab) => tab.type === "table_data" && tab.tableId === table.id,
      () => ({
        id: "tab_tbl_" + table.id + "_" + Date.now(),
        type: "table_data",
        title: table.name,
        tableId: table.id,
        tableName: table.name,
        databaseId: currentDatabase?.id,
      }),
    );
    void enqueueSchemaCheck();
  };

  const findCollection = (collectionId?: string): CollectionSchema | undefined =>
    collectionId
      ? currentDatabase?.collections?.find((c) => c.id === collectionId)
      : undefined;

  const collectionNs = (collection: CollectionSchema): Namespace => ({
    database: collection.database,
    collection: collection.name,
  });

  const handleOpenCollection = (collection: CollectionSchema) => {
    if (!currentDatabase) return;
    const { tabs: next, activeId } = openCollectionTab(
      tabs,
      collection,
      currentDatabase.id,
    );
    if (next === tabs) {
      const paneId = tabPaneId(layout, activeId) ?? activePaneId;
      setLayout(setPaneActiveTab(layout, paneId, activeId));
      showPane(paneId);
    } else {
      openTabInPane(activePaneId, next[next.length - 1]);
    }
    void enqueueSchemaCheck();
  };

  /** The collection whose tab should open its insert drawer once. */
  const [insertDocumentForCollectionId, setInsertDocumentForCollectionId] =
    useState<string | null>(null);
  const clearInsertDocumentRequest = useCallback(
    () => setInsertDocumentForCollectionId(null),
    [],
  );

  const handleInsertDocumentInCollection = (collection: CollectionSchema) => {
    handleOpenCollection(collection);
    setInsertDocumentForCollectionId(collection.id);
  };
  const handleSelectCollectionStructure = (collection: CollectionSchema) => {
    revealTabInPane(
      activePaneId,
      (tab) => tab.type === "schema_designer" && tab.tableId === collection.id,
      () => ({
        id: "tab_schema_" + collection.id + "_" + Date.now(),
        type: "schema_designer",
        title: t("app.tab.structure", { name: collection.name }),
        tableId: collection.id,
        tableName: collection.name,
        databaseId: currentDatabase?.id,
      }),
    );
    void enqueueSchemaCheck();
  };
  const handleNewCollectionIndex = (collection: CollectionSchema) => {
    handleSelectCollectionStructure(collection);
    setNewIndexFor({ tableId: collection.id });
  };

  const handleCreateCollection = async (
    database: string,
    name: string,
    validator: CollectionValidator | null,
  ): Promise<{ error?: string }> => {
    if (!currentDatabase) return { error: t("app.errors.noConnection") };
    try {
      await collectionCreate(
        currentDatabase.id,
        { database, collection: name },
        validator,
      );
    } catch (error) {
      return {
        error: invokeErrorMessage(
          error,
          t("app.errors.createCollectionFailed"),
          t,
        ),
      };
    }
    toast.success(t("app.toast.collectionCreated", { name: `${database}.${name}` }));
    try {
      const schema = await loadSchema(currentDatabase.id);
      const created = schema.collections?.find(
        (c) => c.database === database && c.name === name,
      );
      if (created) handleOpenCollection(created);
    } catch (error) {
      toast.error(
        invokeErrorMessage(error, t("app.errors.refreshSchemaFailed"), t),
      );
    }
    return {};
  };

  const handleConfirmCollectionAction = () => {
    if (!collectionActionConfirm) return;
    const { collection, action } = collectionActionConfirm;
    setPendingByTable((prev) =>
      stageCollectionAction(prev, collection.id, action),
    );
    setCollectionActionConfirm(null);
    openPendingChanges();
  };

  const handleSelectTableSchema = (table: TableSchema) => {
    revealTabInPane(
      activePaneId,
      (tab) => tab.type === "schema_designer" && tab.tableId === table.id,
      () => ({
        id: "tab_schema_" + table.id + "_" + Date.now(),
        type: "schema_designer",
        title: t("app.tab.schema", { name: table.name }),
        tableId: table.id,
        databaseId: currentDatabase?.id,
      }),
    );
    void enqueueSchemaCheck();
  };

  /** The table whose schema tab should open its index editor once. */
  const [newIndexFor, setNewIndexFor] = useState<{
    tableId: string;
    columns?: string[];
  } | null>(null);
  const clearNewIndexRequest = useCallback(() => setNewIndexFor(null), []);
  const handleNewIndex = (table: TableSchema, columns?: string[]) => {
    handleSelectTableSchema(table);
    setNewIndexFor({ tableId: table.id, columns });
  };

  /** Whether the project overview should open its new bucket form once. */
  const [newBucketRequested, setNewBucketRequested] = useState(false);
  const clearNewBucketRequest = useCallback(
    () => setNewBucketRequested(false),
    [],
  );

  /** The routine whose tab should open its editor once. */
  const [editRoutineId, setEditRoutineId] = useState<string | null>(null);
  const clearEditRoutineRequest = useCallback(() => setEditRoutineId(null), []);

  const handleOpenRoutine = (
    routine: RoutineDefinition,
    opts?: { edit?: boolean },
  ) => {
    revealTabInPane(
      activePaneId,
      (tab) => tab.type === "function_designer" && tab.routineId === routine.id,
      () => ({
        id: "tab_routine_" + routine.oid + "_" + Date.now(),
        type: "function_designer",
        title: routineTabTitle(routine, t),
        routineId: routine.id,
        databaseId: currentDatabase?.id,
      }),
    );
    if (opts?.edit) setEditRoutineId(routine.id);
    void enqueueSchemaCheck();
  };

  const viewTabTitle = (view: { name: string; isMaterialized?: boolean }) =>
    t(view.isMaterialized ? "app.tab.materializedView" : "app.tab.view", {
      name: view.name,
    });

  const handleEditView = (view: TableSchema) => {
    revealTabInPane(
      activePaneId,
      (tab) => tab.type === "view_designer" && tab.tableId === view.id,
      () => ({
        id: "tab_view_" + view.id + "_" + Date.now(),
        type: "view_designer",
        title: viewTabTitle(view),
        tableId: view.id,
        databaseId: currentDatabase?.id,
      }),
    );
    void enqueueSchemaCheck();
  };

  const openNewViewDesigner = () => {
    if (!currentDatabase) return;
    openTabInPane(activePaneId, {
      id: "tab_view_new_" + Date.now(),
      type: "view_designer",
      title: t("app.tab.newView"),
      databaseId: currentDatabase.id,
    });
  };

  const handleEditTableOrView = (table: TableSchema) =>
    table.isView ? handleEditView(table) : handleSelectTableSchema(table);

  const openNewRoutineDesigner = () => {
    if (!currentDatabase) return;
    openTabInPane(activePaneId, {
      id: "tab_routine_new_" + Date.now(),
      type: "function_designer",
      title: t("app.tab.newFunction"),
      databaseId: currentDatabase.id,
    });
  };

  const loadRoutineSource = useCallback(
    (routine: RoutineDefinition) => {
      if (!currentDatabase) return Promise.reject(new MessageError("errors.rust.notConnected"));
      return schemaRoutineSource({
        connectionId: currentDatabase.id,
        schema: routine.schema,
        oid: routine.oid,
      });
    },
    [currentDatabase?.id],
  );

  const handleCopyRoutineSignature = (routine: RoutineDefinition) => {
    void navigator.clipboard
      .writeText(
        `${routine.schema}.${routine.name}(${routine.identityArguments})`,
      )
      .then(() => toast.success(t("app.toast.signatureCopied")))
      .catch(() => toast.error(t("ui.copy.failed")));
  };

  const handleOpenRoutineSql = (routine: RoutineDefinition) => {
    loadRoutineSource(routine)
      .then((source) =>
        handleOpenNewQueryTab(
          source.definition,
          activePaneId,
          t("app.tab.query", { name: routine.name }),
        ),
      )
      .catch((err: unknown) =>
        toast.error(
          invokeErrorMessage(err, t("app.errors.loadDefinitionFailed"), t),
        ),
      );
  };

  const handleOpenNewQueryTab = (
    initialSql?: string,
    paneId = activePaneId,
    title?: string,
  ) => {
    if (!currentDatabase) return;
    const type = newQueryTabType(
      engineMeta(currentDatabase.dialect)?.paradigm ?? "relational",
    );
    const existingTitles = tabs
      .filter((t) => t.type === type)
      .map((t) => t.title);
    openTabInPane(paneId, {
      id: (type === "document_query" ? "tab_doc_" : "tab_sql_") + Date.now(),
      type,
      title: title?.trim() || nextUntitledQueryTitle(existingTitles, t),
      databaseId: currentDatabase.id,
      sqlContent:
        initialSql ||
        (type === "document_query"
          ? (documentEngine(currentDatabase.dialect)?.emptyEditorText ?? "")
          : newQuerySql(currentDatabase.tables, currentDatabase.dialect)),
    });
  };

  const handleOpenTableSql = (table: TableSchema) => {
    if (!currentDatabase) return;
    handleOpenNewQueryTab(
      defaultQuerySql(table, currentDatabase.dialect),
      activePaneId,
      t("app.tab.query", { name: table.name }),
    );
  };

  const handleCopyTableSchema = (table: TableSchema) => {
    const dialect = currentDatabase?.dialect;
    const ddl = dialect ? objectDdlFor(dialect) : undefined;
    const viewSql =
      table.isView && ddl
        ? ddl.copyView(table, t)
        : undefined;
    void navigator.clipboard
      .writeText(
        viewSql?.ok && dialect
          ? planScript(viewSql, dialect)
          : dialect
            ? (tableDdlFor(dialect)?.buildTableDdlPreview(table) ?? "")
            : "",
      )
      .then(() => {
        toast.success(
          t(
            table.isView
              ? "app.toast.viewDefinitionCopied"
              : "app.toast.tableSchemaCopied",
          ),
        );
        if (viewSql?.ok) {
          for (const warning of viewSql.warnings) toast.error(warning, 8000);
        }
      })
      .catch(() => toast.error(t("ui.copy.failed")));
  };

  const handleNewPolicy = (table: TableSchema) => {
    const ddl = currentDatabase && accessDdlFor(currentDatabase.dialect);
    if (!ddl) return;
    handleOpenNewQueryTab(
      ddl.policyTemplate(table),
      activePaneId,
      t("app.tab.query", { name: table.name }),
    );
  };

  const handleConfirmTableAction = () => {
    if (!tableActionConfirm) return;
    const { table, action } = tableActionConfirm;
    if (table.isView) {
      const dialect = currentDatabase?.dialect;
      const result = dialect && objectDdlFor(dialect)?.dropView(table, t);
      if (action === "drop" && result?.ok && dialect) {
        stageSchema(
          stagedFromPlan(result, {
            key: viewChangeKey(table),
            objectKind: "view",
            action: "drop",
            schema: table.schema,
            name: table.name,
            title: t("app.staged.deleteView", {
              noun: t(
                table.isMaterialized
                  ? "viewDesigner.noun.materialized"
                  : "viewDesigner.noun.view",
              ),
              name: table.name,
            }),
            effects: { closeTableId: table.id },
          }, dialect),
        );
      }
      setTableActionConfirm(null);
      openPendingChanges();
      return;
    }
    setPendingByTable((prev) => ({
      ...prev,
      [table.id]: stageTableAction(prev[table.id] || emptyPending(), action),
    }));
    if (action === "drop" && currentDatabase) {
      const removed =
        schemaQueue.length -
        withoutAccessChanges(schemaQueue, currentDatabase.id, table.id).length;
      setSchemaQueue((prev) =>
        withoutAccessChanges(prev, currentDatabase.id, table.id),
      );
      if (removed > 0) {
        toast(
          t("app.toast.accessChangesRemoved", {
            count: removed,
            changes: String(removed),
            name: `${table.schema}.${table.name}`,
          }),
          "default",
          5000,
        );
      }
    }
    setTableActionConfirm(null);
    openPendingChanges();
  };

  const syncFocus = (nextLayout: LayoutNode, preferredPaneId: string) => {
    setLayout(nextLayout);
    setFocusedPaneId(resolveFocusedPaneId(nextLayout, preferredPaneId));
  };

  /** Pushes tabs about to be closed onto the closed-tab stack, with their pane and position. */
  const rememberClosedTabs = (paneId: string, tabIds: string[]) => {
    const pane = paneById(layout, paneId);
    if (!pane) return;
    // Reverse pane order, so repeated reopens restore a batch left to right at its old positions.
    const entries = tabIds
      .map((id) => ({
        tab: tabs.find((t) => t.id === id),
        index: pane.tabIds.indexOf(id),
      }))
      .filter(
        (e): e is { tab: WorkspaceTab; index: number } =>
          Boolean(e.tab) && e.index >= 0,
      )
      .sort((a, b) => b.index - a.index)
      .map(({ tab, index }) => ({ tab, paneId, index }));
    if (entries.length > 0) setClosedTabs((prev) => pushClosed(prev, entries));
  };

  const handleCloseTab = (paneId: string, tabId: string) => {
    const closing = paneTab(paneId, tabId);
    if (closing?.isPinned) return;
    if (closing) rememberClosedTabs(paneId, [tabId]);
    setTabs((prev) => prev.filter((tab) => tab.id !== tabId));
    syncFocus(removeTabFromPane(layout, paneId, tabId), paneId);
  };

  const closeTabsForTables = (tableIds: string[]) => {
    const drop = new Set(tableIds);
    const closeIds = tabs
      .filter(
        (tab) =>
          Boolean(tab.tableId && drop.has(tab.tableId)) &&
          (tab.type === "table_data" ||
            tab.type === "schema_designer" ||
            tab.type === "view_designer"),
      )
      .map((tab) => tab.id);
    if (closeIds.length === 0) return;
    const closeSet = new Set(closeIds);
    let nextLayout = layout;
    for (const tabId of closeIds) {
      const paneId = tabPaneId(nextLayout, tabId);
      if (paneId) nextLayout = removeTabFromPane(nextLayout, paneId, tabId);
    }
    setTabs((prev) => prev.filter((tab) => !closeSet.has(tab.id)));
    syncFocus(nextLayout, focusedPaneId);
  };

  const closeTabsForTable = (tableId: string) => closeTabsForTables([tableId]);

  const closeTabsWhere = (predicate: (tab: WorkspaceTab) => boolean) => {
    const closeIds = tabs.filter(predicate).map((tab) => tab.id);
    if (closeIds.length === 0) return;
    const closeSet = new Set(closeIds);
    let nextLayout = layout;
    for (const tabId of closeIds) {
      const paneId = tabPaneId(nextLayout, tabId);
      if (paneId) nextLayout = removeTabFromPane(nextLayout, paneId, tabId);
    }
    setTabs((prev) => prev.filter((tab) => !closeSet.has(tab.id)));
    syncFocus(nextLayout, focusedPaneId);
  };

  const closeTabsForRoutine = (routineId: string) =>
    closeTabsWhere(
      (tab) => tab.type === "function_designer" && tab.routineId === routineId,
    );

  const handleCloseTabs = (
    paneId: string,
    tabId: string,
    kind: CloseTabKind,
  ) => {
    const pane = paneById(layout, paneId);
    if (!pane) return;
    const result = closePaneTabs(tabs, pane.tabIds, tabId, kind);
    if (result.removedTabIds.length === 0) return;
    rememberClosedTabs(paneId, result.removedTabIds);
    const nextActive = result.tabIds.includes(pane.activeTabId)
      ? pane.activeTabId
      : (result.tabIds[result.tabIds.length - 1] ?? "");
    const nextLayout = collapseEmptyPane(
      replacePane(layout, paneId, {
        ...pane,
        tabIds: result.tabIds,
        activeTabId: nextActive,
      }),
    );
    setTabs(result.tabs);
    syncFocus(nextLayout, paneId);
  };

  const handleReorderTabs = (
    paneId: string,
    fromIndex: number,
    toIndex: number,
  ) => {
    if (fromIndex === toIndex) return;
    setLayout((prev) => reorderPaneTabs(prev, paneId, fromIndex, toIndex));
  };

  const handleRenameTab = (tabId: string, title: string) => {
    setTabs((prev) => renameTab(prev, tabId, title));
  };

  const handleSplitPane = (
    paneId: string,
    tabId: string,
    direction: SplitDirection,
    side: SplitSide,
  ) => {
    const source = paneTab(paneId, tabId);
    if (!source) return;
    const clone = cloneTabForSplit(source, newSplitTabId(source));
    const newLeaf = {
      type: "leaf" as const,
      id: nextLayoutId("pane"),
      tabIds: [clone.id],
      activeTabId: clone.id,
    };
    setTabs((prev) => [...prev, clone]);
    const next = splitPane(layout, paneId, direction, side, newLeaf);
    syncFocus(next, newLeaf.id);
  };

  const handleSelectPaneTab = (paneId: string, tabId: string) => {
    setLayout((prev) => setPaneActiveTab(prev, paneId, tabId));
    setFocusedPaneId(paneId);
  };

  const handleReopenClosedTab = () => {
    const tableIds = new Set(currentDatabase?.tables.map((t) => t.id) ?? []);
    const openIds = new Set(tabs.map((t) => t.id));
    const popped = popReopenable(closedTabs, (tab) => {
      if (!currentDatabase || openIds.has(tab.id)) return false;
      if (tab.databaseId && tab.databaseId !== currentDatabase.id) return false;
      const collectionExists = (id?: string) =>
        Boolean(id && currentDatabase.collections?.some((c) => c.id === id));
      if (tab.type === "table_data") {
        return Boolean(tabTable(currentDatabase.tables, tab));
      }
      if (tab.type === "schema_designer") {
        return Boolean(
          tab.tableId &&
            (tableIds.has(tab.tableId) || collectionExists(tab.tableId)),
        );
      }
      if (tab.type === "view_designer" && tab.tableId) {
        return tableIds.has(tab.tableId);
      }
      if (tab.type === "collection_documents") {
        return collectionExists(tab.tableId);
      }
      if (tab.type === "function_designer" && tab.routineId) {
        return Boolean(
          currentDatabase.routines?.some((r) => r.id === tab.routineId),
        );
      }
      return true;
    });
    if (!popped) {
      toast.error(t("app.missing.closedTab"));
      return;
    }
    const { entry, rest } = popped;
    const inOriginalPane = Boolean(paneById(layout, entry.paneId));
    const targetId = inOriginalPane ? entry.paneId : activePaneId;
    setClosedTabs(rest);
    setTabs((prev) => [...prev, entry.tab]);
    setLayout((prev) => {
      const next = addTabToPane(prev, targetId, entry.tab.id);
      const last = (paneById(next, targetId)?.tabIds.length ?? 0) - 1;
      // Back at its old position in its own pane; appended when it lands in another pane.
      return inOriginalPane
        ? reorderPaneTabs(next, targetId, last, Math.min(entry.index, last))
        : next;
    });
    setFocusedPaneId(targetId);
  };

  const selectFocusedPaneTab = (
    pick: (tabIds: string[], activeId: string) => string | null,
  ) => {
    const pane = paneById(layout, activePaneId);
    const id = pane ? pick(pane.tabIds, pane.activeTabId) : null;
    if (id) handleSelectPaneTab(activePaneId, id);
  };

  const toggleSidebar = () => setSidebarCollapsed((collapsed) => !collapsed);
  const updateSidebarWidth = (width: number) => setSidebarWidth(width);

  useEffect(() => {
    writeSidebarCollapsed(safeLocalStorage(), sidebarCollapsed);
  }, [sidebarCollapsed]);

  // Persist once the drag settles rather than on every pointer move.
  useEffect(() => {
    if (!sidebarResizing) writeSidebarWidth(safeLocalStorage(), sidebarWidth);
  }, [sidebarWidth, sidebarResizing]);

  const handleResizeSplit = (splitId: string, sizes: [number, number]) => {
    setLayout((prev) => resizeSplit(prev, splitId, sizes));
  };

  const handleDeleteSavedQuery = async (id: string) => {
    await savedQueriesDelete(id);
    setSavedQueries(savedQueries.filter((sq) => sq.id !== id));
  };

  const handleUpdateSavedQueryTags = async (id: string, newTags: string[]) => {
    await savedQueriesUpdateTags(id, newTags);
    setSavedQueries(
      savedQueries.map((sq) => (sq.id === id ? { ...sq, tags: newTags } : sq)),
    );
  };

  const getPending = (tableId: string) =>
    pendingByTable[tableId] || emptyPending();

  const stagePending = (
    tableId: string,
    update: (pending: PendingModifications) => PendingModifications,
  ) => {
    setPendingByTable((prev) => {
      const next = update(prev[tableId] ?? emptyPending());
      if (!hasPending(next)) {
        const { [tableId]: _, ...rest } = prev;
        return rest;
      }
      return { ...prev, [tableId]: next };
    });
  };

  useEffect(() => {
    // Tabs parked under other connections keep their query results for the session.
    const parked = workspaceRef.current?.tabs ?? [];
    const liveIds = [...tabs, ...parked].map((tab) => tab.id);
    setSqlTabStates((prev) => pruneSqlTabState(prev, liveIds));
    setDocumentQueryStates((prev) => pruneSqlTabState(prev, liveIds));
    pruneTabFormState(liveIds);
  }, [tabs]);

  const bumpDataRevisions = (tableIds: string[]) => {
    setDataRevisions((prev) => {
      const next = { ...prev };
      for (const id of tableIds) next[id] = (next[id] ?? 0) + 1;
      return next;
    });
  };

  const handleSqlChange = (tabId: string, sql: string) => {
    setTabs((prev) => {
      const tab = prev.find((item) => item.id === tabId);
      if (!tab || tab.sqlContent === sql) return prev;
      return prev.map((item) =>
        item.id === tabId ? { ...item, sqlContent: sql } : item,
      );
    });
  };

  const handleDeleteRows = (
    table: TableSchema,
    pks: unknown[],
    rows: Record<string, unknown>[],
  ) => {
    setPendingByTable((prev) => ({
      ...prev,
      [table.id]: stageRowDeletes(prev[table.id] ?? emptyPending(), table, pks, rows),
    }));
  };

  const runLookup = async (sql: string) => {
    if (!currentDatabase)
      return {
        rows: [] as Record<string, unknown>[],
        error: t("errors.rust.notConnected"),
      };
    const res = await queryExecute({
      connectionId: currentDatabase.id,
      sql,
      recordHistory: false,
    });
    const result = res.results[0];
    return {
      rows: (result?.rows || []) as Record<string, unknown>[],
      error: result?.error,
    };
  };

  const insertTableRow = async (
    table: TableSchema,
    sql: string,
  ): Promise<{ error?: string }> => {
    if (!currentDatabase) return { error: t("errors.rust.notConnected") };
    try {
      const res = await queryExecute({ connectionId: currentDatabase.id, sql });
      const error = firstExecutionError(res.results);
      if (error) return { error };
      await refreshTableRows(table);
      bumpDataRevisions([table.id]);
      await refreshHistory();
      const inserted = insertedRowResult(res.results);
      if (inserted) toast.success(statementOutcome(inserted, t).message);
      return {};
    } catch (e: unknown) {
      return {
        error: invokeErrorMessage(
          e,
          t("lib.workspace.relational.insertFailed"),
          t,
        ),
      };
    }
  };

  const openActivityLog = () => {
    closeSettings();
    setIsPendingChangesOpen(false);
    setIsActivityLogOpen(true);
  };

  const openPendingChanges = () => {
    closeSettings();
    setIsActivityLogOpen(false);
    setPendingError(null);
    setPendingConfirm(null);
    setPendingStatus(null);
    setIsPendingChangesOpen(true);
  };

  /** Without `file` the user picks one first; with it, the import owns the file from here on. */
  const openImport = async (target: ImportTarget, file?: ImportFileInfo) => {
    const release = () => {
      if (file) importRelease(file.id).catch(() => undefined);
    };
    if (!currentDatabase) {
      release();
      return;
    }
    const { id, dialect } = currentDatabase;
    const blocked = importBlockedReason(target, getPending(importTargetId(target)), t);
    if (blocked) {
      release();
      toast.error(blocked);
      return;
    }
    const hold = sessions.hold(id);
    const isTargetOpen = () => currentDbIdRef.current === id && !hold.moved();
    try {
      const opened = file ?? (await pickImportFile(t("import.pickTitle"), isTargetOpen));
      if (opened) setImportRequest({ connectionId: id, dialect, target, file: opened });
    } catch (error) {
      toast.error(invokeErrorMessage(error, t("import.pickFailed"), t));
    }
  };

  const stageImportedRows = (connectionId: string, target: ImportTarget, item: PendingImport) => {
    const targetId = importTargetId(target);
    const pending = pendingForConnection(stagedRef.current.pendingByConnection, connectionId);
    const blocked = importBlockedReason(target, pending[targetId], t);
    if (blocked) {
      toast.error(blocked);
      return false;
    }
    const stage = importStager(targetId, item);
    setPendingByConnection((prev) => updateConnectionPending(prev, connectionId, stage));
    setImportRequest(null);
    openPendingChanges();
    return true;
  };

  /** Commit / Discard from the menu: the drawer opens with that confirmation armed. */
  const openPendingChangesToConfirm = (commandId: string) => {
    if (pendingCount === 0) return;
    openPendingChanges();
    setPendingConfirm(pendingConfirmForCommand(commandId));
  };

  const handleUpdateCell = (
    tableId: string,
    pkValue: unknown,
    colName: string,
    oldVal: unknown,
    newVal: unknown,
  ) => {
    setPendingByTable((prev) => ({
      ...prev,
      [tableId]: stageCellUpdate(prev[tableId] ?? emptyPending(), pkValue, colName, oldVal, newVal),
    }));
  };

  const handleCancelChange = (ref: PendingChangeRef) => {
    setPendingByTable((prev) => {
      const current = prev[ref.tableId] || emptyPending();
      const nextMods = removeChange(current, ref);
      if (!hasPending(nextMods)) {
        const { [ref.tableId]: _, ...rest } = prev;
        return rest;
      }
      return { ...prev, [ref.tableId]: nextMods };
    });
    setPendingStatus(t("app.pending.discarded"));
    setPendingError(null);
  };

  const handleCancelAllChanges = () => {
    const total =
      countPendingChanges(pendingByTable) + currentSchemaChanges.length;
    setPendingByTable(() => ({}));
    setSchemaQueue((prev) =>
      prev.filter((change) => change.connectionId !== currentDatabase?.id),
    );
    setPendingStatus(
      total === 0
        ? null
        : t("app.pending.discardedMany", {
            count: total,
            changes: String(total),
          }),
    );
    setPendingError(null);
  };

  // Tabs, rows and messages belong to the open connection; a late apply must not touch them.
  const isStillOpen = (hold: SessionHold) =>
    currentDbIdRef.current === hold.connectionId && hold.isCurrent();

  /** The session an apply runs on; undefined, with the reason shown, when there is none to run on. */
  const holdForApply = () => {
    const hold = currentDatabase && sessions.hold(currentDatabase.id);
    if (hold?.canSend()) return hold;
    setPendingError(t("app.errors.reconnect"));
    return undefined;
  };

  const profileName = (id: string) =>
    profiles.find((profile) => profile.id === id)?.name ?? id;

  const reportFor = (hold: SessionHold) =>
    createApplyReport(
      hold,
      profileName(hold.connectionId),
      () => currentDbIdRef.current,
      {
        drawer: setPendingError,
        error: (message) => toast.error(message),
        info: (message) => toast(message),
      },
      t,
    );

  /** For rows an apply changed and could not load again; the next connect loads them. */
  const markStale = (hold: SessionHold, tableIds: string[]) => {
    if (!hold.moved()) staleTablesRef.current.mark(hold.connectionId, tableIds);
  };

  const addImportedCounts = (counts: ImportedCounts) => {
    if (!currentDatabase || Object.keys(counts).length === 0) return;
    setDatabases((prev) =>
      prev.map((db) =>
        db.id === currentDatabase.id
          ? withImportedCounts(db, currentDatabase, counts)
          : db,
      ),
    );
  };

  const applyDocumentChanges = async (
    hold: SessionHold,
    report: ApplyReport,
    bundles: TablePendingBundle[],
    only: PendingChangeRef | null,
  ): Promise<DocumentApplyResult> => {
    const { connectionId } = hold;
    const result = await runDocumentApply(bundles, only, {
      findCollection,
      pending: getPending,
      documentsApply: (ns, ops) => documentsApply(connectionId, ns, ops),
      canSend: hold.canSend,
      stage: (tableId, update) => {
        if (!hold.moved()) stagePending(tableId, update);
      },
      settle: async ({ touched, dropped, counts }) => {
        addImportedCounts(counts);
        if (dropped.length > 0 && !hold.moved()) {
          const droppedIds = new Set(dropped.map((collection) => collection.id));
          setPendingByTable((prev) => withoutDroppedCollections(prev, droppedIds));
          setSchemaQueue((prev) =>
            withoutCollectionSchemaOps(prev, connectionId, dropped.map(collectionNs)),
          );
          const closing = new Set(
            [...droppedIds].flatMap((id) =>
              closableCollectionTabIds(tabs, id, connectionId),
            ),
          );
          if (isStillOpen(hold))
            closeTabsWhere((tab) => closing.has(tab.id));
        }
        if (isStillOpen(hold)) bumpDataRevisions(touched);
        else markStale(hold, touched);
        await refreshHistory();
      },
      reloadSchema: async () => {
        if (!isStillOpen(hold)) return;
        try {
          await loadSchema(connectionId);
        } catch (e: unknown) {
          if (isStillOpen(hold)) throw e;
        }
      },
    }, t);
    if (result.failure) report.failed(result.failure);
    if (!isStillOpen(hold)) return result;
    const status = documentApplyStatus(result, only, t);
    if (status) setPendingStatus(status);
    return result;
  };

  const runDocumentSchemaOp = (connectionId: string) => (op: DocumentSchemaOp) =>
    op.kind === "dropIndex"
      ? collectionIndexDrop(connectionId, op.ns, op.name)
      : collectionSetValidator(connectionId, op.ns, op.validator);

  const handleApproveChange = async (ref: PendingChangeRef) => {
    const hold = holdForApply();
    if (!hold || !currentDatabase) return;
    const bundles = flattenPending(
      pendingByTable,
      pendingTables,
      dialectModule(currentDatabase.dialect)?.defaultSchema,
    );
    const bundle = bundles.find((item) => item.tableId === ref.tableId);
    if (!bundle) return;
    const report = reportFor(hold);
    if (documentConnection) {
      setApplyingChangeKey(changeKey(ref));
      setPendingError(null);
      try {
        report.interrupted(
          await applyDocumentChanges(hold, report, [bundle], ref),
        );
      } catch (e: unknown) {
        report.failed(
          invokeErrorMessage(e, t("app.errors.applyChangeFailed"), t),
        );
      } finally {
        setApplyingChangeKey(null);
      }
      return;
    }
    const sql = sqlForChange(bundle, ref, currentDatabase.dialect);
    if ((ref.kind === "update" || ref.kind === "delete") && !sql) {
      setPendingError(
        t("lib.pending.unidentifiedRows", { table: `${bundle.schema}.${bundle.tableName}` }),
      );
      return;
    }
    if (!sql) return;
    const counts = { applied: 0, unsent: 0 };
    /** Ends an apply whose connection is no longer the one on screen. */
    const leave = async () => {
      markStale(hold, [ref.tableId]);
      report.interrupted(counts);
      await refreshHistory();
    };
    setApplyingChangeKey(changeKey(ref));
    setPendingError(null);
    try {
      const res = await queryExecute({
        connectionId: currentDatabase.id,
        sql,
        echoLimit: ref.kind === "import" ? IMPORT_ECHO_LIMIT : undefined,
      });
      const error = firstExecutionError(res.results);
      if (error) {
        report.failed(
          error,
          ref.kind === "import" ? unconfirmedImportNote(res.results, t) : undefined,
        );
        return;
      }
      counts.applied = 1;
      if (!hold.moved()) {
        const sent = { [ref.tableId]: changePart(getPending(ref.tableId), ref) };
        setPendingByTable((prev) => withoutApplied(prev, sent));
      }
      if (ref.kind === "import") {
        const imports = bundle.imports.filter(({ id }) => id === ref.importId);
        addImportedCounts(
          importedCounts([{ ...bundle, imports }], { emptied: [], applied: [ref.tableId] }),
        );
      }
      reloadOverview();
      if (!isStillOpen(hold)) {
        await leave();
        return;
      }
      if (ref.kind === "drop") {
        closeTabsForTable(ref.tableId);
        await loadSchema(currentDatabase.id);
      } else if (bundle.table) {
        await refreshTableRows(bundle.table);
      }
      bumpDataRevisions([ref.tableId]);
      await refreshHistory();
      if (isStillOpen(hold)) setPendingStatus(appliedSummary(res.results, 0, t));
      else await leave();
    } catch (e: unknown) {
      if (counts.applied > 0 && !isStillOpen(hold))
        markStale(hold, [ref.tableId]);
      report.rejected(
        invokeErrorMessage(e, t("app.errors.applyChangeFailed"), t),
        counts,
      );
    } finally {
      setApplyingChangeKey(null);
    }
  };

  const handleApproveAllChanges = async () => {
    const hold = holdForApply();
    if (!hold || !currentDatabase) return;
    const report = reportFor(hold);
    const counts = { applied: 0, unsent: 0 };
    const bundles = flattenPending(
      pendingByTable,
      pendingTables,
      dialectModule(currentDatabase.dialect)?.defaultSchema,
    );
    if (documentConnection) {
      const collectionChanges = currentSchemaChanges.filter(
        (change) => change.document,
      );
      if (bundles.length === 0 && collectionChanges.length === 0) return;
      const connectionId = currentDatabase.id;
      setApplyingAllChanges(true);
      setPendingError(null);
      try {
        const rows = await applyDocumentChanges(hold, report, bundles, null);
        counts.applied = rows.applied;
        counts.unsent = rows.unsent;
        const remaining = documentSchemaStep(
          collectionChanges,
          connectionId,
          rows,
        );
        if (!remaining) {
          if (rows.failure && !hold.canSend())
            counts.unsent += collectionChanges.length;
          report.interrupted(counts);
          return;
        }
        const { applied, failure, unsent } = await applyDocumentSchemaChanges(
          remaining,
          runDocumentSchemaOp(connectionId),
          hold.canSend,
          t,
        );
        counts.applied += applied.length;
        counts.unsent += unsent;
        await refreshHistory();
        if (applied.length > 0) {
          setSchemaQueue((prev) =>
            prev.filter((entry) => !applied.includes(entry)),
          );
        }
        if (failure) report.failed(failure);
        report.interrupted(counts);
        if (applied.length > 0 && isStillOpen(hold)) {
          await loadSchema(connectionId);
          if (!isStillOpen(hold)) {
            report.interrupted(counts);
            return;
          }
          setPendingStatus(
            documentApplyStatus({ ...rows, applied: counts.applied }, null, t),
          );
        }
      } catch (e: unknown) {
        report.rejected(
          invokeErrorMessage(e, t("app.errors.applyChangesFailed"), t),
          counts,
        );
      } finally {
        setApplyingAllChanges(false);
      }
      return;
    }
    const unidentified = unidentifiedRowTable(bundles);
    if (unidentified) {
      setPendingError(t("lib.pending.unidentifiedRows", { table: unidentified }));
      return;
    }
    const rowSql = rowStatementsForAll(bundles, currentDatabase.dialect);
    const schemaChanges = currentSchemaChanges;
    const scripts = applyAllScripts(rowSql, schemaChanges, {
      transactionalDdl: dialectModule(currentDatabase.dialect)?.capabilities
        .transactionalDdl,
      dialect: currentDatabase.dialect,
    });
    const total = countPendingChanges(pendingByTable) + schemaChanges.length;
    if (scripts.length === 0 || total === 0) return;
    const transactional = schemaChanges.filter(
      (change) => change.transactional,
    );
    const separate = schemaChanges.filter((change) => !change.transactional);
    const hasTransaction = Boolean(rowSql.trim()) || transactional.length > 0;
    const applied: StagedSchemaChange[] = [];
    let rowsApplied = false;
    let importCounts: ImportedCounts = {};
    let results: QueryExecutionResult[] = [];
    const execute = (sql: string, echoLimit?: number) =>
      report.attempt(
        async () => {
          const res = await queryExecute({
            connectionId: currentDatabase.id,
            sql,
            echoLimit,
          });
          results = res.results;
          return firstExecutionError(res.results) ?? null;
        },
        (e) => invokeErrorMessage(e, t("app.errors.applyChangesFailed"), t),
      );
    const markRowsStale = () => {
      if (rowsApplied)
        markStale(hold, bundles.map((bundle) => bundle.tableId));
    };
    /** Ends an apply whose connection is no longer the one on screen. */
    const leave = async () => {
      markRowsStale();
      report.interrupted(counts);
      await refreshHistory();
    };
    const showCommitted = async (
      { emptied, applied, dropped }: CommittedChanges,
      sent: Record<string, PendingModifications>,
    ) => {
      const changed = new Set([...emptied, ...Object.keys(sent)]);
      if (changed.size === 0) return;
      if (!hold.moved()) setPendingByTable((prev) => withoutApplied(prev, sent));
      const counts = importedCounts(bundles, { emptied, applied });
      addImportedCounts(counts);
      try {
        if (dropped.length > 0 && isStillOpen(hold)) {
          const schema = await loadSchema(currentDatabase.id);
          addImportedCounts(counts);
          if (isStillOpen(hold)) applySchemaEffects([], schema, dropped);
        }
        if (isStillOpen(hold)) {
          await Promise.all(
            bundles
              .filter((bundle) => bundle.table && changed.has(bundle.tableId) && bundle.tableAction !== "drop")
              .map((bundle) => refreshTableRows(bundle.table as TableSchema)),
          );
          bumpDataRevisions([...changed]);
        }
        await refreshHistory();
      } catch {
        // The drawer already shows why the apply failed; an error from reloading must not replace it.
      }
      if (!isStillOpen(hold)) markStale(hold, [...changed]);
    };
    let rowResults: QueryExecutionResult[] = [];
    setApplyingAllChanges(true);
    setPendingError(null);
    try {
      let next = 0;
      if (hasTransaction) {
        const error = await execute(scripts[next++], echoLimitFor(bundles));
        if (error) {
          const committed = committedBeforeFailure(bundles, results, currentDatabase.dialect);
          report.failed(error, committedNote(committed, bundles, t));
          const sent = Object.fromEntries(
            Object.entries(pendingByTable).filter(([id]) => committed.applied.includes(id)),
          );
          if (!hold.canSend())
            report.interrupted({ applied: countPendingChanges(sent), unsent: separate.length });
          await showCommitted(committed, sent);
          return;
        }
        rowsApplied = true;
        rowResults = rowStatementResults(
          results,
          rowStatementCount(bundles, currentDatabase.dialect),
        );
        counts.applied = countPendingChanges(pendingByTable) + transactional.length;
        reloadOverview();
        const tableIds = bundles.map((bundle) => bundle.tableId);
        importCounts = importedCounts(bundles, { emptied: tableIds, applied: tableIds });
        addImportedCounts(importCounts);
        applied.push(...transactional);
        if (!hold.moved())
          setPendingByTable((prev) => withoutApplied(prev, pendingByTable));
        setSchemaQueue((prev) =>
          prev.filter((change) => !transactional.includes(change)),
        );
      }
      const { failure, unsent } = await sendInOrder(
        separate,
        async (change) => {
          const error = await execute(scripts[next++]);
          return error ? `${change.title}: ${error}` : null;
        },
        hold.canSend,
        (change) => {
          applied.push(change);
          counts.applied += 1;
          reloadOverview();
          setSchemaQueue((prev) => prev.filter((entry) => entry !== change));
        },
      );
      counts.unsent = unsent;
      if (failure) report.failed(failure);
      report.interrupted(counts);
      if (!isStillOpen(hold)) {
        await leave();
        return;
      }
      const droppedIds = rowsApplied
        ? bundles
            .filter((bundle) => bundle.tableAction === "drop")
            .map((bundle) => bundle.tableId)
        : [];
      if (droppedIds.length > 0 || applied.length > 0) {
        const schema = await loadSchema(currentDatabase.id);
        addImportedCounts(importCounts);
        if (!isStillOpen(hold)) {
          await leave();
          return;
        }
        applySchemaEffects(applied, schema, droppedIds);
      }
      if (rowsApplied) {
        await Promise.all(
          bundles
            .filter((bundle) => bundle.table && bundle.tableAction !== "drop")
            .map((bundle) => refreshTableRows(bundle.table as TableSchema)),
        );
        bumpDataRevisions(bundles.map((bundle) => bundle.tableId));
      }
      await refreshHistory();
      if (!isStillOpen(hold)) await leave();
      else if (counts.applied > 0)
        setPendingStatus(appliedSummary(rowResults, applied.length, t));
    } catch (e: unknown) {
      if (!isStillOpen(hold)) markRowsStale();
      report.rejected(
        invokeErrorMessage(e, t("app.errors.applyChangesFailed"), t),
        counts,
      );
    } finally {
      setApplyingAllChanges(false);
    }
  };

  const stageSchema = (change: StagedSchemaChange) => {
    if (!currentDatabase) return;
    const replacing = currentSchemaChanges.some(
      (entry) => entry.key === change.key,
    );
    setSchemaQueue((prev) =>
      stageSchemaChange(prev, { ...change, connectionId: currentDatabase.id }),
    );
    setPendingError(null);
    setPendingStatus(null);
    toast.success(
      t(replacing ? "app.toast.stagedUpdated" : "app.toast.staged", {
        title: change.title,
      }),
    );
  };

  const applySchemaEffects = (
    changes: StagedSchemaChange[],
    schema: DatabaseSchema,
    droppedTableIds: string[] = [],
  ) => {
    const closeTables = new Set(droppedTableIds);
    const closeRoutines = new Set<string>();
    const routineMoves = new Map<string, RoutineDefinition>();
    const tableMoves = new Map<string, string>();
    for (const change of changes) {
      const effects = change.effects;
      if (!effects) continue;
      if (effects.closeTableId) closeTables.add(effects.closeTableId);
      if (effects.closeRoutineId) closeRoutines.add(effects.closeRoutineId);
      if (effects.retargetTable)
        tableMoves.set(
          effects.retargetTable.fromId,
          effects.retargetTable.toId,
        );
      if (effects.retargetRoutine) {
        const routine = resolveRoutine(
          schema.routines ?? [],
          effects.retargetRoutine,
        );
        if (routine) routineMoves.set(effects.retargetRoutine.fromId, routine);
      }
    }
    if (routineMoves.size > 0 || tableMoves.size > 0) {
      setTabs((prev) =>
        prev.map((tab) => {
          const routine = tab.routineId
            ? routineMoves.get(tab.routineId)
            : undefined;
          if (routine)
            return {
              ...tab,
              routineId: routine.id,
              title: routineTabTitle(routine, t),
            };
          const tableId = tab.tableId ? tableMoves.get(tab.tableId) : undefined;
          if (tableId) return { ...tab, tableId };
          return tab;
        }),
      );
    }
    closeTabsWhere(
      (tab) =>
        (Boolean(tab.tableId && closeTables.has(tab.tableId)) &&
          (tab.type === "table_data" ||
            tab.type === "schema_designer" ||
            tab.type === "view_designer")) ||
        (tab.type === "function_designer" &&
          Boolean(tab.routineId && closeRoutines.has(tab.routineId))),
    );
  };

  const handleApproveSchemaChange = async (key: string) => {
    const change = currentSchemaChanges.find((entry) => entry.key === key);
    const hold = change && holdForApply();
    if (!hold || !currentDatabase) return;
    const report = reportFor(hold);
    const counts = { applied: 0, unsent: 0 };
    setApplyingChangeKey(`schema:${key}`);
    setPendingError(null);
    try {
      if (change.document) {
        const { failure } = await applyDocumentSchemaChanges(
          [change],
          runDocumentSchemaOp(currentDatabase.id),
          hold.canSend,
          t,
        );
        await refreshHistory();
        if (failure) {
          report.failed(failure);
          return;
        }
        setSchemaQueue((prev) => prev.filter((entry) => entry !== change));
        counts.applied = 1;
        if (isStillOpen(hold)) await loadSchema(currentDatabase.id);
        if (isStillOpen(hold)) setPendingStatus(t("lib.document.applied.single"));
        else report.interrupted(counts);
        return;
      }
      const res = await queryExecute({
        connectionId: currentDatabase.id,
        sql: schemaChangeScript(change, currentDatabase.dialect),
      });
      const error = firstExecutionError(res.results);
      if (error) {
        report.failed(error);
        return;
      }
      setSchemaQueue((prev) => prev.filter((entry) => entry !== change));
      counts.applied = 1;
      if (!isStillOpen(hold)) {
        report.interrupted(counts);
        await refreshHistory();
        return;
      }
      reloadOverview();
      const schema = await loadSchema(currentDatabase.id);
      if (!isStillOpen(hold)) {
        report.interrupted(counts);
        return;
      }
      applySchemaEffects([change], schema);
      await refreshHistory();
      if (isStillOpen(hold)) setPendingStatus(t("lib.document.applied.single"));
      else report.interrupted(counts);
    } catch (e: unknown) {
      report.rejected(
        invokeErrorMessage(e, t("app.errors.applyChangeFailed"), t),
        counts,
      );
    } finally {
      setApplyingChangeKey(null);
    }
  };

  const handleCancelSchemaChange = (key: string) => {
    setSchemaQueue((prev) =>
      removeSchemaChange(prev, key, currentDatabase?.id),
    );
    setPendingStatus(t("app.pending.discarded"));
    setPendingError(null);
  };

  const openErd = () => {
    revealTabInPane(
      activePaneId,
      (tab) => tab.type === "erd_schema",
      () => ({
        id: "tab_erd_" + Date.now(),
        type: "erd_schema",
        title: t("app.tab.erd"),
        databaseId: currentDatabase?.id,
      }),
    );
    void enqueueSchemaCheck();
  };

  const platformOverviewAvailable = Boolean(
    currentDatabase &&
      dialectModule(currentDatabase.dialect)?.capabilities.platformOverview,
  );

  // Not the saved profile: that one can already point at another project.
  const openedProfile = sessions.profile(currentDatabase?.id);
  /** The same answer the destructive warning goes by. */
  const environmentOf = (connectionId: string | undefined) =>
    reachedProfile(
      sessions.profile(connectionId),
      profiles.find((saved) => saved.id === connectionId),
    )?.environment;
  const currentEnvironment = environmentOf(currentDatabase?.id);
  const dashboardRef =
    openedProfile &&
    engineMeta(openedProfile.dialect)?.platformProject?.(openedProfile).ref;
  const shownSavedQueries = savedQueriesFor(
    savedQueries,
    profiles.map((p) => (p.id === openedProfile?.id ? openedProfile : p)),
    currentDatabase?.id,
  );

  const openPlatformOverview = () => {
    if (!platformOverviewAvailable) return;
    setNewBucketRequested(false);
    const existing = tabs.find((tab) => tab.type === "platform_overview");
    const paneId = existing && tabPaneId(layout, existing.id);
    if (existing && paneId) {
      setLayout(setPaneActiveTab(layout, paneId, existing.id));
      showPane(paneId);
      return;
    }
    openTabInPane(activePaneId, {
      id: "tab_platform_" + Date.now(),
      type: "platform_overview",
      title: t("app.tab.platform"),
      databaseId: currentDatabase?.id,
    });
  };

  const openNewBucket = () => {
    openPlatformOverview();
    setNewBucketRequested(true);
  };

  const openMetrics = () => {
    revealTabInPane(
      activePaneId,
      (tab) => tab.type === "metrics",
      () => ({
        id: "tab_metrics_" + Date.now(),
        type: "metrics",
        title: t("app.tab.metrics"),
        databaseId: currentDatabase?.id,
      }),
    );
  };

  /** Staged changes and loaded rows came from the database the connection used to reach. */
  const forgetPreviousTarget = (id: string) => {
    overviewCache.forget([id]);
    schemaGuard.forget(id);
    delete fingerprintByConnection.current[id];
    setDatabases((prev) => prev.filter((d) => d.id !== id));
    const discarded =
      countPendingChanges(
        pendingForConnection(stagedRef.current.pendingByConnection, id),
      ) +
      stagedRef.current.schemaQueue.filter((change) => change.connectionId === id).length;
    dropStagedChanges([id]);
    setImportRequest(null);
    staleTablesRef.current.take(id);
    const loaded = tablesLoadedFrom(tableFetchRef.current, id);
    for (const tableId of loaded) {
      delete tableFetchRef.current[tableId];
      // A load still in flight answers for the old database.
      tableLoadSeq.current[tableId] += 1;
    }
    forgetTableRows(loaded);
    const otherTabIds = [...tabs, ...(workspaceRef.current?.tabs ?? [])]
      .filter((tab) => tab.databaseId !== id)
      .map((tab) => tab.id);
    setSqlTabStates((prev) => pruneSqlTabState(prev, otherTabIds));
    setDocumentQueryStates((prev) => pruneSqlTabState(prev, otherTabIds));
    const open = [...tabs, ...(workspaceRef.current?.tabs ?? [])];
    forgetTabFormState(savedObjectTabIds(open, id));
    setDataEpoch((epoch) => epoch + 1);
    if (discarded > 0)
      toast(
        t("app.pending.discardedOnMove", {
          count: discarded,
          changes: String(discarded),
        }),
      );
  };

  const handleOpenConnection = useCallback(
    async (id: string, options?: { reconnect?: boolean }) => {
      closeSettings();
      if (currentDbId === id && !options?.reconnect) {
        return;
      }
      const attempt = sessions.begin(id, currentDbId);
      /** A newer attempt, or going back to the list, owns the screen now. */
      const isReplaced = () => {
        if (attempt.isLatest()) return false;
        if (!attempt.isReplacedBySame())
          void connectionsDisconnect(id).catch(() => undefined);
        return true;
      };
      setConnectingId(id);
      setConnectError(null);
      try {
        if (currentDbId) {
          await connectionsDisconnect(currentDbId).catch(() => undefined);
        }
        if (isReplaced()) return;
        const opened = await checkingHostKey(() => connectionsConnect(id));
        if (isReplaced()) return;
        // Compared on connect, not on save: until then the open session still
        // reaches the old database and its changes can be applied there.
        const moved = sessions.connected(opened);
        if (moved) forgetPreviousTarget(id);
        if (unloadedByMove({ moved, openId: currentDbId, id }))
          unloadedRef.current = true;
        const schema = await loadSchema(id);
        if (isReplaced()) return;
        const unloaded = unloadedRef.current;
        unloadedRef.current = false;
        setCurrentDbId(schema.id);
        const stale = staleTablesRef.current.take(id);
        if (currentDbId === id) {
          for (const table of schema.tables)
            if (stale.includes(table.id)) void refreshTableRows(table);
        } else {
          // Their tabs are not on screen yet, and load what is missing when they are.
          for (const tableId of stale) {
            delete tableFetchRef.current[tableId];
            delete loadedPagesRef.current[tableId];
          }
        }
        if (stale.length > 0) bumpDataRevisions(stale);
        if (currentDbId && currentDbId !== id)
          overviewCache.forget([currentDbId]);
        if (options?.reconnect) setOverviewRevision((n) => n + 1);
        // Park the connection we are leaving, then restore the target's own workspace.
        let stored = workspaceRef.current ?? EMPTY_WORKSPACE;
        // Unloaded tabs are already stored, newer than `tabs` in this closure.
        if (currentDbId && !unloaded) {
          stored = mergeConnectionTabs(
            stored,
            currentDbId,
            tabs,
            activeTabId || null,
          );
        }
        const restored = restoreConnectionTabs(stored, id);
        workspaceRef.current = {
          ...mergeConnectionTabs(
            stored,
            id,
            restored.tabs,
            restored.activeTabId,
          ),
          currentConnectionId: id,
        };
        setTabs(restored.tabs);
        setLayout(
          singlePane(
            restored.tabs.map((t) => t.id),
            restored.activeTabId ?? "",
            ROOT_PANE_ID,
          ),
        );
        setFocusedPaneId(ROOT_PANE_ID);
        if (!workspaceGuard.current.loaded) {
          toast.error(tRef.current("app.errors.tabsNotSaved"));
        }
        await refreshHistory();
      } catch (e: unknown) {
        if (isReplaced()) return;
        const message = invokeErrorMessage(
          e,
          tRef.current("app.errors.connectFailed"),
          tRef.current,
        );
        setConnectError(message);
        if (currentDbId) toast.error(message);
        if (unloadedRef.current) {
          unloadedRef.current = false;
          sessions.begin(null, id);
          setConnectingId(null);
          setCurrentDbId(null);
          await connectionsDisconnect(id).catch(() => undefined);
        }
      } finally {
        if (attempt.isLatest()) setConnectingId(null);
      }
    },
    [
      activeTabId,
      checkingHostKey,
      currentDbId,
      loadSchema,
      refreshHistory,
      refreshTableRows,
      sessions,
      t,
      tabs,
    ],
  );

  const handleBackToConnections = useCallback(async () => {
    closeSettings();
    sessions.begin(null, currentDbId);
    unloadedRef.current = false;
    setConnectingId(null);
    if (currentDbId) {
      workspaceRef.current = {
        ...mergeConnectionTabs(
          workspaceRef.current ?? EMPTY_WORKSPACE,
          currentDbId,
          tabs,
          activeTabId || null,
        ),
        currentConnectionId: currentDbId,
      };
      delete fingerprintByConnection.current[currentDbId];
      overviewCache.forget([currentDbId]);
      await connectionsDisconnect(currentDbId).catch(() => undefined);
    }
    setCurrentDbId(null);
    setConnectError(null);
  }, [activeTabId, currentDbId, sessions, tabs]);

  const handleDeleteConnection = useCallback(
    async (id: string) => {
      await connectionsDelete(id);
      setProfiles((prev) => prev.filter((p) => p.id !== id));
      setDatabases((prev) => prev.filter((d) => d.id !== id));
      delete fingerprintByConnection.current[id];
      dropStagedChanges([id]);
      overviewCache.forget([id]);
      if (workspaceRef.current) {
        const next = dropConnectionTabs(workspaceRef.current, id);
        workspaceRef.current = next;
        setSqlTabStates((prev) =>
          pruneSqlTabState(
            prev,
            (currentDbId === id ? next.tabs : [...tabs, ...next.tabs]).map(
              (tab) => tab.id,
            ),
          ),
        );
        workspaceGuard.current.save(next).catch(() => undefined);
      }
      if (currentDbId === id) {
        setCurrentDbId(null);
      }
    },
    [currentDbId, tabs],
  );

  const openNewConnection = (folderId?: string | null) => {
    setEditingProfile(null);
    setDefaultFolderId(folderId ?? null);
    setIsConnectionModalOpen(true);
  };

  const openEditConnection = (profile: ConnectionProfile) => {
    setEditingProfile(profile);
    setDefaultFolderId(null);
    setIsConnectionModalOpen(true);
  };

  const reconnectCurrentConnection = () => {
    // Reconnecting the open connection parks and restores its own tabs, so the workspace is kept.
    if (currentDbId)
      void handleOpenConnection(currentDbId, { reconnect: true });
  };

  const editCurrentConnection = () => {
    const profile = profiles.find((p) => p.id === currentDbId);
    if (profile) openEditConnection(profile);
  };

  const closeConnectionModal = () => {
    setIsConnectionModalOpen(false);
    setEditingProfile(null);
    setDefaultFolderId(null);
  };

  const isSecurityOpen = settingsSection === "security";
  useEffect(() => {
    if (!isSecurityOpen) return;
    setIsKeychainAvailable(null);
    let cancelled = false;
    keychainAvailable()
      .then((ok) => {
        if (!cancelled) setIsKeychainAvailable(ok);
      })
      .catch(() => {
        if (!cancelled) setIsKeychainAvailable(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isSecurityOpen]);

  const handleToggleKeychain = async (enabled: boolean) => {
    try {
      const saved = await updateSettings({ keychainEnabled: enabled });
      setAppSettings(saved);
    } catch (err) {
      toast.error(
        invokeErrorMessage(err, t("app.errors.keychainChangeFailed"), t),
      );
      setIsKeychainAvailable(await keychainAvailable().catch(() => false));
    }
  };

  const handleToggleWarnDestructive = async (enabled: boolean) => {
    try {
      const saved = await updateSettings({ warnDestructive: enabled });
      setAppSettings(saved);
    } catch (err) {
      toast.error(
        invokeErrorMessage(err, t("app.errors.settingChangeFailed"), t),
      );
    }
  };

  const handleSaveConnection = async (input: SaveConnectionInput) => {
    const saved = await connectionsSave(input);
    setProfiles(await connectionsList());
    if (!shouldConnectAfterSave(input)) {
      const stillElsewhere =
        currentDbId === saved.id &&
        pointsElsewhere(sessions.profile(saved.id), saved);
      toast.success(
        t(
          stillElsewhere
            ? "app.toast.connectionUpdatedElsewhere"
            : "app.toast.connectionUpdated",
        ),
      );
      return;
    }
    await handleOpenConnection(saved.id);
  };

  const handleCreateFolder = async (name: string) => {
    const created = await foldersSave({ name });
    setFolders(await foldersList());
    return created;
  };

  const handleRenameFolder = async (id: string, name: string) => {
    await foldersSave({ id, name });
    setFolders(await foldersList());
  };

  const handleDeleteFolder = async (id: string, deleteConnections: boolean) => {
    const memberIds = profiles
      .filter((profile) => profile.folderId === id)
      .map((profile) => profile.id);
    await foldersDelete(id, deleteConnections);
    setFolders(await foldersList());
    setProfiles(await connectionsList());
    if (deleteConnections) {
      setDatabases((prev) =>
        prev.filter((database) => !memberIds.includes(database.id)),
      );
      dropStagedChanges(memberIds);
      overviewCache.forget(memberIds);
      if (currentDbId && memberIds.includes(currentDbId)) {
        setCurrentDbId(null);
      }
    }
  };

  const handleMoveConnection = async (
    id: string,
    folderId: string | null,
    beforeId?: string | null,
  ) => {
    await connectionsMove(id, folderId, beforeId);
    setProfiles(await connectionsList());
  };

  const executeViewCreate = async (
    tabId: string,
    sql: string,
    target: { schema: string; name: string },
  ): Promise<{ error?: string }> => {
    if (!currentDatabase) return { error: t("errors.rust.notConnected") };
    const res = await queryExecute({ connectionId: currentDatabase.id, sql });
    const error = firstExecutionError(res.results);
    if (error) return { error };
    const schema = await loadSchema(currentDatabase.id);
    await refreshHistory();
    const view = schema.tables.find(
      (t) => t.schema === target.schema && t.name === target.name,
    );
    if (view) {
      setTabs((prev) =>
        prev.map((tab) =>
          tab.id === tabId
            ? { ...tab, tableId: view.id, title: viewTabTitle(view) }
            : tab,
        ),
      );
    }
    return {};
  };

  const executeRoutineDdl = async (
    tabId: string,
    sql: string,
    target?: RoutineTarget,
  ): Promise<{ error?: string }> => {
    if (!currentDatabase) return { error: t("errors.rust.notConnected") };
    const res = await queryExecute({ connectionId: currentDatabase.id, sql });
    const error = firstExecutionError(res.results);
    if (error) return { error };
    const schema = await loadSchema(currentDatabase.id);
    await refreshHistory();
    const routine = target
      ? resolveRoutine(schema.routines ?? [], target)
      : undefined;
    if (routine) {
      setTabs((prev) =>
        prev.map((tab) =>
          tab.id === tabId
            ? {
                ...tab,
                routineId: routine.id,
                title: routineTabTitle(routine, t),
              }
            : tab,
        ),
      );
    }
    return {};
  };

  const confirmRun = async (
    connectionId: string,
    text: string,
    withdrawn: AbortSignal,
  ): Promise<boolean> => {
    const hold = sessions.hold(connectionId);
    const isSameConnection = connectionCheck(hold);
    const profile = reachedProfile(
      hold.profile,
      profiles.find((saved) => saved.id === connectionId),
    );
    if (!profile) return true;
    const confirmed = await mayRun({
      text,
      environment: profile.environment,
      enabled: appSettings.warnDestructive,
      findRisks: (sql) => statementRisks(connectionId, sql),
      ask: (risks) => runQuestions.ask({ risks, profile }, withdrawn),
    });
    if (!confirmed || isSameConnection()) return confirmed;
    toast.error(t("warning.connectionChanged"));
    return false;
  };

  const renderTabContent = (tab: WorkspaceTab) => {
    if (!currentDatabase) {
      return (
        <div className="h-full flex flex-col items-center justify-center text-muted-foreground gap-3">
          <Database className="w-8 h-8 text-primary opacity-50" />
          <p className="text-sm">{t("app.loading")}</p>
        </div>
      );
    }

    switch (tab.type) {
      case "collection_documents": {
        const collection = findCollection(tab.tableId);
        if (!collection || !documentEngine(currentDatabase.dialect)) {
          return (
            <div className="flex-1 flex items-center justify-center text-muted-foreground text-sm">
              {t("app.missing.collection")}
            </div>
          );
        }
        return (
          <CollectionView
            key={`${tab.id}:${dataEpoch}`}
            connectionId={currentDatabase.id}
            dialect={currentDatabase.dialect}
            collection={collection}
            isFocusedPane={tab.id === activeTabId}
            onSchemaChanged={() => void refreshSchemas()}
            insertRequested={insertDocumentForCollectionId === collection.id}
            onInsertRequestHandled={clearInsertDocumentRequest}
            pendingModifications={getPending(collection.id)}
            onStagePending={(update) => stagePending(collection.id, update)}
            onImport={() => void openImport({ kind: "collection", collection })}
            importBlockedReason={importBlockedReason(
              { kind: "collection", collection },
              getPending(collection.id),
              t,
            )}
            dataRevision={dataRevisions[collection.id] ?? 0}
          />
        );
      }
      case "table_data": {
        const table = tabTable(currentDatabase.tables, tab);
        if (!table) {
          return (
            <div className="flex-1 flex items-center justify-center text-muted-foreground text-sm">
              {t("app.missing.table")}
            </div>
          );
        }
        const rows = tableRows[table.id] || [];
        const pending = getPending(table.id);
        // Rows loaded earlier for this connection are shown as they are; refresh re-fetches.
        const fetched = tableFetchRef.current[table.id];
        const cachedPage = cachedTablePage(
          fetched,
          currentDatabase.id,
          table.id in tableRows,
        );
        const failure = loadFailureToShow({
          failure: tableFailures[table.id],
          connectionId: currentDatabase.id,
          hasPage: Boolean(cachedPage),
          loading: Boolean(tableLoading[table.id]),
        });
        const isLoading =
          Boolean(tableLoading[table.id]) || (!cachedPage && !failure);
        return (
          <TableDataGrid
            key={`${tab.id}:${dataEpoch}`}
            registerMenuScope
            isFocusedPane={tab.id === activeTabId}
            table={table}
            dialect={currentDatabase.dialect}
            rows={rows}
            pagination={
              cachedPage
                ? {
                    pageSize: cachedPage.limit,
                    offset: cachedPage.offset,
                    filters: cachedPage.filters,
                  }
                : undefined
            }
            loadedPage={
              cachedPage ? loadedPagesRef.current[table.id] : undefined
            }
            matchCount={tableMatches[table.id]}
            isLoading={isLoading}
            body={
              failure ? (
                <TableLoadError
                  message={failure}
                  onRetry={() => void refreshTableRows(table)}
                />
              ) : undefined
            }
            readOnly={table.rowsReadOnly}
            readOnlyReason={rowsReadOnlyReason(table, t)}
            pendingModifications={pending}
            tables={currentDatabase.tables}
            onOpenTable={handleSelectTableData}
            filterRequest={
              tableFilterRequest?.tableId === table.id
                ? tableFilterRequest.filter
                : undefined
            }
            onFilterRequestHandled={clearTableFilterRequest}
            onLookup={runLookup}
            onLoadRows={(limit, offset, filters) =>
              loadTableRows(table, limit, offset, filters)
            }
            onFetchAllRows={async () => {
              const res = await tablePreview({
                connectionId: currentDatabase.id,
                schema: table.schema,
                table: table.name,
                limit: Number.MAX_SAFE_INTEGER,
                offset: 0,
                filters: activeFilters(
                  tableFetchRef.current[table.id]?.filters ?? [],
                ),
              });
              if (res.error) throw new Error(res.error);
              return (res.rows ?? []) as Record<string, unknown>[];
            }}
            onUpdateCell={(pk, col, oldV, newV) =>
              handleUpdateCell(table.id, pk, col, oldV, newV)
            }
            onInsertRow={(sql) => insertTableRow(table, sql)}
            onImport={() => void openImport({ kind: "table", table })}
            importBlockedReason={importBlockedReason({ kind: "table", table }, pending, t)}
            onDeleteSelectedRows={(pks) =>
              handleDeleteRows(table, pks, tableRows[table.id] || [])
            }
          />
        );
      }
      case "sql_editor":
        return (
          <SqlEditorTab
            key={tab.id}
            isFocusedPane={tab.id === activeTabId}
            initialSql={tab.sqlContent ?? tab.sqlQuery ?? ""}
            onSqlChange={(sql) => handleSqlChange(tab.id, sql)}
            tabState={sqlTabStates[tab.id] ?? emptySqlTabState()}
            onTabStateChange={(update) =>
              setSqlTabStates((prev) => ({
                ...prev,
                [tab.id]: update(prev[tab.id] ?? emptySqlTabState()),
              }))
            }
            dataRevisions={dataRevisions}
            grid={{
              getPending,
              onUpdateCell: handleUpdateCell,
              onDeleteRows: handleDeleteRows,
              onInsertRow: insertTableRow,
              onLookup: runLookup,
              onOpenTable: handleSelectTableData,
            }}
            currentDatabase={currentDatabase}
            savedQueries={shownSavedQueries}
            confirmRun={(sql, withdrawn) =>
              confirmRun(currentDatabase.id, sql, withdrawn)
            }
            onExecuteQuery={async (sql, options) => {
              const res = await queryExecute({
                connectionId: currentDatabase.id,
                sql,
                ...(options?.silent ? { recordHistory: false } : {}),
                ...(options?.unpaged ? {} : { pageSize: QUERY_PAGE_SIZE }),
              });
              if (!options?.silent) {
                await refreshHistory();
                void enqueueSchemaCheck();
              }
              return res.results;
            }}
            onStatementRanges={(sql) =>
              sqlStatementRanges(sql, currentDatabase.id)
            }
            onQueryPage={(sql, limit, offset, withCount) =>
              queryPage({
                connectionId: currentDatabase.id,
                sql,
                limit,
                offset,
                withCount,
              })
            }
            onBookmarkQuery={async (title, sql, description, tags) => {
              const newSq: SavedQuery = {
                id: "sq_" + Date.now(),
                title,
                description,
                sql,
                databaseId: currentDatabase.id,
                tags: tags && tags.length > 0 ? tags : ["Analytics"],
                createdAt: new Date().toISOString(),
                isBookmarked: true,
              };
              await savedQueriesSave(newSq);
              setSavedQueries([newSq, ...savedQueries]);
            }}
            onDeleteSavedQuery={handleDeleteSavedQuery}
            onUpdateSavedQueryTags={handleUpdateSavedQueryTags}
            onLoadSavedQuery={(title) => handleRenameTab(tab.id, title)}
          />
        );
      case "document_query":
        return (
          <DocumentQueryTab
            key={tab.id}
            connectionId={currentDatabase.id}
            isFocusedPane={tab.id === activeTabId}
            initialText={tab.sqlContent ?? ""}
            onTextChange={(text) => handleSqlChange(tab.id, text)}
            profileDatabase={openedProfile?.database ?? ""}
            collections={currentDatabase.collections ?? []}
            savedQueries={shownSavedQueries}
            confirmRun={(text, withdrawn) =>
              confirmRun(currentDatabase.id, text, withdrawn)
            }
            state={documentQueryStates[tab.id] ?? EMPTY_DOCUMENT_QUERY_STATE}
            onStateChange={(next) =>
              setDocumentQueryStates((prev) => ({ ...prev, [tab.id]: next }))
            }
            onExecuted={async () => {
              await refreshHistory();
              void enqueueSchemaCheck();
            }}
            onBookmarkQuery={async (title, text, description, tags) => {
              const newSq: SavedQuery = {
                id: "sq_" + Date.now(),
                title,
                description,
                sql: text,
                databaseId: currentDatabase.id,
                tags: tags && tags.length > 0 ? tags : ["Analytics"],
                createdAt: new Date().toISOString(),
                isBookmarked: true,
              };
              await savedQueriesSave(newSq);
              setSavedQueries([newSq, ...savedQueries]);
            }}
            onLoadSavedQuery={(title) => handleRenameTab(tab.id, title)}
          />
        );
      case "erd_schema":
        return (
          <InteractiveErd
            key={tab.id}
            database={currentDatabase}
            onSelectTableData={handleSelectTableData}
            onSelectTableSchema={handleSelectTableSchema}
          />
        );
      case "schema_designer": {
        const structureOf = findCollection(tab.tableId);
        const documentMeta = documentEngine(currentDatabase.dialect);
        if (structureOf && documentMeta) {
          return (
            <CollectionStructure
              key={`${tab.id}:${dataEpoch}`}
              connectionId={currentDatabase.id}
              collection={structureOf}
              capabilities={documentMeta.documentCapabilities}
              keyKinds={documentMeta.indexKeyKinds}
              disabled={currentDatabase.status !== "connected"}
              newIndexRequested={newIndexFor?.tableId === structureOf.id}
              onNewIndexRequestHandled={clearNewIndexRequest}
              onStage={stageSchema}
              stagedKeys={stagedKeys}
              onSchemaChanged={() => void loadSchema(currentDatabase.id)}
            />
          );
        }
        const table = findTable(tab.tableId);
        if (!tab.tableId && documentConnection) {
          return (
            <CreateTableDesigner
              key={tab.id}
              tabId={tab.id}
              disabled={currentDatabase.status !== "connected"}
              collectionMode={{
                databases: collectionDatabases(currentDatabase),
                onCreate: handleCreateCollection,
              }}
            />
          );
        }
        if (!tab.tableId) {
          return (
            <CreateTableDesigner
              key={tab.id}
              tabId={tab.id}
              tables={currentDatabase.tables}
              dialect={currentDatabase.dialect}
              disabled={currentDatabase.status !== "connected"}
              onExecute={async (sql) => {
                const res = await queryExecute({
                  connectionId: currentDatabase.id,
                  sql,
                });
                const error = firstExecutionError(res.results);
                if (error) return { error };
                await loadSchema(currentDatabase.id);
                await refreshHistory();
                return {};
              }}
              onCreated={({ schema, name }) =>
                toast.success(
                  t("app.toast.tableCreated", { name: `${schema}.${name}` }),
                )
              }
            />
          );
        }
        if (!table) {
          return (
            <div className="flex-1 flex items-center justify-center text-muted-foreground text-sm">
              {t("app.missing.selectTable")}
            </div>
          );
        }
        return (
          <TableSchemaDesigner
            key={tab.id}
            table={table}
            tables={currentDatabase.tables}
            dialect={currentDatabase.dialect}
            disabled={currentDatabase.status !== "connected"}
            serverVersionNum={currentDatabase.serverVersionNum}
            newIndexRequested={newIndexFor?.tableId === table.id}
            newIndexColumns={newIndexFor?.columns}
            onNewIndexRequestHandled={clearNewIndexRequest}
            onStage={stageSchema}
            stagedKeys={stagedKeys}
            stagedChanges={currentSchemaChanges}
            onUnstage={handleCancelSchemaChange}
            onNewPolicy={handleNewPolicy}
            onExecute={async (sql) => {
              const res = await queryExecute({
                connectionId: currentDatabase.id,
                sql,
              });
              const error = firstExecutionError(res.results);
              if (error) return { error };
              reloadOverview();
              await loadSchema(currentDatabase.id);
              await refreshHistory();
              return {};
            }}
          />
        );
      }
      case "function_designer": {
        const routines = currentDatabase.routines ?? [];
        const routine = tab.routineId
          ? routines.find((entry) => entry.id === tab.routineId)
          : undefined;
        if (tab.routineId && !routine) {
          return (
            <div className="flex-1 flex items-center justify-center text-muted-foreground text-sm">
              {t("app.missing.routine")}
            </div>
          );
        }
        const schemas = designerSchemas(
          [...currentDatabase.tables, ...routines],
          dialectModule(currentDatabase.dialect)?.defaultSchema ?? "",
        ).sort();
        return (
          <RoutineDesigner
            key={`${tab.id}:${dataEpoch}`}
            tabId={tab.id}
            routine={routine}
            defaultSchema={
              schemas.includes("public") ? "public" : (schemas[0] ?? "public")
            }
            schemas={schemas}
            languages={currentDatabase.languages ?? []}
            dialect={currentDatabase.dialect}
            disabled={currentDatabase.status !== "connected"}
            editRequested={Boolean(routine && editRoutineId === routine.id)}
            onEditRequestHandled={clearEditRoutineRequest}
            loadSource={loadRoutineSource}
            onExecute={(sql, target) => executeRoutineDdl(tab.id, sql, target)}
            onOpenSql={(sql, title) =>
              handleOpenNewQueryTab(sql, activePaneId, title)
            }
            onStage={stageSchema}
            stagedChange={
              routine
                ? currentSchemaChanges.find(
                    (change) => change.key === routineChangeKey(routine),
                  )
                : undefined
            }
            onOpenPending={openPendingChanges}
          />
        );
      }
      case "view_designer": {
        const view = tab.tableId
          ? currentDatabase.tables.find((t) => t.id === tab.tableId && t.isView)
          : undefined;
        if (tab.tableId && !view) {
          return (
            <div className="flex-1 flex items-center justify-center text-muted-foreground text-sm">
              {t("app.missing.view")}
            </div>
          );
        }
        const schemas = designerSchemas(
          [...currentDatabase.tables, ...(currentDatabase.routines ?? [])],
          dialectModule(currentDatabase.dialect)?.defaultSchema ?? "",
        ).sort();
        return (
          <ViewDesigner
            key={`${tab.id}:${dataEpoch}`}
            tabId={tab.id}
            view={view}
            defaultSchema={
              schemas.includes("public") ? "public" : (schemas[0] ?? "public")
            }
            schemas={schemas}
            dialect={currentDatabase.dialect}
            serverVersionNum={currentDatabase.serverVersionNum}
            disabled={currentDatabase.status !== "connected"}
            onExecute={(sql, target) => executeViewCreate(tab.id, sql, target)}
            onStage={stageSchema}
            stagedChange={
              view
                ? currentSchemaChanges.find(
                    (change) => change.key === viewChangeKey(view),
                  )
                : undefined
            }
            onOpenPending={openPendingChanges}
            onOpenSql={(sql, title) =>
              handleOpenNewQueryTab(sql, activePaneId, title)
            }
            onDelete={(target) =>
              setTableActionConfirm({ table: target, action: "drop" })
            }
          />
        );
      }
      case "metrics":
        return <DatabaseMetrics key={tab.id} database={currentDatabase} />;
      case "platform_overview":
        if (!platformOverviewAvailable) {
          return (
            <div className="flex-1 flex items-center justify-center text-muted-foreground text-sm">
              {t("app.missing.platform")}
            </div>
          );
        }
        return (
          <DashboardContext
            value={
              dashboardRef
                ? { projectRef: dashboardRef, open: openInBrowser }
                : undefined
            }
          >
            <PlatformOverviewTab
              key={`${tab.id}:${dataEpoch}`}
              database={currentDatabase}
              endpoint={openedProfile}
              revision={overviewRevision}
              stagedChanges={currentSchemaChanges}
              onStage={stageSchema}
              onUnstage={handleCancelSchemaChange}
              onOpenTable={handleSelectTableData}
              onOpenSql={(sql, title) =>
                handleOpenNewQueryTab(sql, activePaneId, title)
              }
              onNewIndex={handleNewIndex}
              onNewPolicy={handleNewPolicy}
              newBucketRequested={newBucketRequested}
              onNewBucketRequestHandled={clearNewBucketRequest}
              onExecute={async (sql) => {
                const res = await queryExecute({
                  connectionId: currentDatabase.id,
                  sql,
                });
                await refreshHistory();
                return {
                  rows: res.results[0]?.rows ?? [],
                  error: firstExecutionError(res.results),
                };
              }}
            />
          </DashboardContext>
        );
      default:
        return null;
    }
  };

  const paneTabCount = paneById(layout, activePaneId)?.tabIds.length ?? 0;
  const structureLocked = isStructureLocked(
    currentDatabase?.tables,
    tabs.find((tab) => tab.id === activeTabId)?.tableId,
  );
  const policyTable = policyTarget(
    currentDatabase?.dialect,
    currentDatabase?.tables,
    tabs.find((tab) => tab.id === activeTabId)?.tableId,
  );
  const hasPolicyTarget = Boolean(policyTable);
  const activeTable = findTable(activeTab?.tableId);
  const activeCollection = findCollection(activeTab?.tableId);
  const tableReadOnly = Boolean(activeTable?.isView || activeTable?.rowsReadOnly);
  const isOverlayOpen =
    isCommandPaletteOpen ||
    isShortcutsOpen ||
    whatsNew.isOpen ||
    isConnectionModalOpen ||
    isPendingChangesOpen ||
    importRequest !== null ||
    isActivityLogOpen ||
    Boolean(tableActionConfirm) ||
    Boolean(routineToDrop) ||
    Boolean(collectionActionConfirm) ||
    Boolean(runWarning) ||
    Boolean(hostKeyQuestion);
  const commandContext = useMemo(
    () =>
      deriveCommandContext({
        tabs,
        activeTabId,
        currentDbId,
        pendingCount,
        paneTabCount,
        closedTabCount: closedTabs.length,
        structureLocked,
        tableReadOnly,
        policyTarget: hasPolicyTarget,
        platformOverview: platformOverviewAvailable,
        dashboardLink: Boolean(dashboardRef),
        routines: dialectModule(currentDatabase?.dialect ?? "PostgreSQL")
          ?.capabilities.routines,
        paradigm: currentDatabase
          ? engineMeta(currentDatabase.dialect)?.paradigm
          : undefined,
        modals: { isOverlayOpen, isSettingsOpen },
        workspaceCovered: isSettingsOpen,
      }),
    [
      tabs,
      activeTabId,
      currentDbId,
      pendingCount,
      paneTabCount,
      closedTabs.length,
      isOverlayOpen,
      isSettingsOpen,
      currentDatabase?.dialect,
      structureLocked,
      tableReadOnly,
      hasPolicyTarget,
      platformOverviewAvailable,
      dashboardRef,
    ],
  );

  const pendingChangesAvailable = isCommandAvailable("query.review", commandContext);
  const importAvailable = isCommandAvailable("file.import", commandContext);

  const importIntoActiveTab = () => {
    if (activeCollection) void openImport({ kind: "collection", collection: activeCollection });
    else if (activeTable) void openImport({ kind: "table", table: activeTable });
  };

  const openNewTableDesigner = () => {
    if (!currentDatabase) return;
    openTabInPane(activePaneId, {
      id: "tab_schema_new_" + Date.now(),
      type: "schema_designer",
      title: t(documentConnection ? "app.tab.newCollection" : "app.tab.newTable"),
      databaseId: currentDatabase.id,
    });
  };

  const refreshSchemas = async () => {
    if (!currentDatabase) return;
    const error = await refreshConnectionSchemas(
      loadSchema,
      currentDatabase.id,
      t,
    );
    if (error) toast.error(error);
  };

  const openInBrowser = (url: string) => {
    openUrl(url).catch((err: unknown) =>
      toast.error(invokeErrorMessage(err, t("app.errors.openLinkFailed"), t)),
    );
  };

  const openExternalLink = (id: ExternalLinkId) =>
    openInBrowser(EXTERNAL_LINKS[id]);

  const openDashboard = () => {
    if (dashboardRef) openInBrowser(dashboardUrl(dashboardRef, "home"));
  };

  const selectSettingsSection = (id: SettingsSectionId) => {
    if (id !== settingsSection) themeEditing.close();
    setSettingsSection(id);
    setLastSettingsSection(id);
  };

  const openSettingsAt = (section: SettingsSectionId) => {
    // These paint above Settings and hold nothing to lose. A form stays open over it.
    setIsCommandPaletteOpen(false);
    setIsShortcutsOpen(false);
    closeWhatsNew();
    setIsActivityLogOpen(false);
    setIsPendingChangesOpen(false);
    // An element that turns inert can lose the focus without a blur event, and a cell editor
    // stages its value on blur.
    if (!isSettingsOpen) (document.activeElement as HTMLElement | null)?.blur();
    selectSettingsSection(section);
  };

  const openSettings = () =>
    openSettingsAt(settingsSection ?? lastSettingsSection);

  const newTheme = () => {
    // A color being typed in an open editor is set on blur, and the copy should have it.
    (document.activeElement as HTMLElement | null)?.blur();
    openSettingsAt("themes");
    themeEditing.duplicate(findTheme(getAppearance()).id);
  };

  const updateInPlace = (
    change: (current: AppearancePreferences) => AppearancePreferences,
  ) =>
    keepViewInPlace(settingsScrollerRef.current, () =>
      updateAppearance(change),
    );

  const appearanceCommands = {
    "app.themes": () => openSettingsAt("themes"),
    "file.newTheme": newTheme,
    "view.toggleTheme": toggleMode,
    "view.textLarger": () =>
      updateInPlace((current) => changeTextSize(current, 1)),
    "view.textSmaller": () =>
      updateInPlace((current) => changeTextSize(current, -1)),
    "view.textReset": () => updateInPlace(resetTextSize),
    "view.resetAppearance": () => {
      if (themeEditing.themeId !== null) {
        // A color being typed belongs to the theme, which is kept.
        (document.activeElement as HTMLElement | null)?.blur();
        themeEditing.close();
      }
      updateInPlace(resetAppearance);
    },
  };

  const renderSettingsSection = (id: SettingsSectionId): React.JSX.Element => {
    switch (id) {
      case "themes":
        return (
          <ThemesSection
            editing={themeEditing}
            overlayOpen={isOverlayOpen}
            onReset={appearanceCommands["view.resetAppearance"]}
          />
        );
      case "language":
        return <LanguageSection />;
      case "accessibility":
        return (
          <AccessibilitySection
            motionPreference={motionPreference}
            onChangeMotionPreference={setMotionPreference}
          />
        );
      case "security":
        return (
          <SecuritySection
            keychainEnabled={appSettings.keychainEnabled}
            keychainAvailable={isKeychainAvailable}
            onToggleKeychain={handleToggleKeychain}
            warnDestructive={appSettings.warnDestructive}
            onToggleWarnDestructive={handleToggleWarnDestructive}
          />
        );
      case "updates":
        return (
          <UpdatesSection
            appVersion={appVersion}
            updateStatus={updateStatus}
            onCheckForUpdates={checkForAppUpdateManually}
            onRestartToUpdate={restartToUpdate}
          />
        );
    }
  };

  useAppMenu({
    context: commandContext,
    handlers: {
      "app.settings": openSettings,
      ...appearanceCommands,
      "app.checkUpdates": checkForAppUpdateManually,
      "file.newQuery": () => handleOpenNewQueryTab(),
      "file.newConnection": () => openNewConnection(),
      "file.newTable": openNewTableDesigner,
      "file.newView": openNewViewDesigner,
      "file.newFunction": openNewRoutineDesigner,
      "file.newIndex": () => {
        const collection = activeTab?.tableId
          ? findCollection(activeTab.tableId)
          : undefined;
        if (
          collection &&
          (activeTab?.type === "collection_documents" ||
            activeTab?.type === "schema_designer")
        ) {
          if (!collectionIndexesManageable(collection)) {
            toast.error(t("app.errors.viewHasNoIndexes"));
            return;
          }
          handleNewCollectionIndex(collection);
          return;
        }
        const table = activeTab?.tableId
          ? findTable(activeTab.tableId)
          : undefined;
        if (!table) return;
        if (table.isView) {
          toast.error(t("app.errors.indexesOnTables"));
          return;
        }
        handleNewIndex(table);
      },
      "file.newPolicy": () => {
        if (policyTable) handleNewPolicy(policyTable);
      },
      "file.newBucket": openNewBucket,
      "file.import": importIntoActiveTab,
      "file.closeWindow": () => getCurrentWindow().close(),
      "app.quit": () => getCurrentWindow().close(),
      "file.closeTab": () => handleCloseTab(activePaneId, activeTabId),
      "file.closeOthers": () =>
        handleCloseTabs(activePaneId, activeTabId, "others"),
      "file.closeRight": () =>
        handleCloseTabs(activePaneId, activeTabId, "right"),
      "file.reopenTab": handleReopenClosedTab,
      "query.review": openPendingChanges,
      // Destructive: they keep the drawer's two-step confirmation, opening it already armed.
      "query.commit": () => openPendingChangesToConfirm("query.commit"),
      "query.discard": () => openPendingChangesToConfirm("query.discard"),
      "conn.switch": () => {
        if (currentDbId) setSwitcherRequest((n) => n + 1);
      },
      "conn.back": () => void handleBackToConnections(),
      "conn.edit": editCurrentConnection,
      "conn.reconnect": reconnectCurrentConnection,
      "conn.disconnect": () => void handleBackToConnections(),
      "conn.refreshSchema": () => void refreshSchemas(),
      "conn.refreshTable": refreshActiveTable,
      "view.palette": () => setIsCommandPaletteOpen((open) => !open),
      "view.toggleSidebar": toggleSidebar,
      "view.erd": openErd,
      "view.platform": openPlatformOverview,
      "view.dashboard": openDashboard,
      "view.metrics": openMetrics,
      "view.activity": openActivityLog,
      "view.nextTab": () =>
        selectFocusedPaneTab((ids, active) => adjacentTabId(ids, active, 1)),
      "view.prevTab": () =>
        selectFocusedPaneTab((ids, active) => adjacentTabId(ids, active, -1)),
      ...Object.fromEntries(
        [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [
          `view.tab.${n}`,
          () => selectFocusedPaneTab((ids) => nthTabId(ids, n)),
        ]),
      ),
      "view.splitRight": () =>
        handleSplitPane(activePaneId, activeTabId, "row", "after"),
      "view.toggleFullscreen": async () => {
        const win = getCurrentWindow();
        await win.setFullscreen(!(await win.isFullscreen()));
      },
      "view.splitDown": () =>
        handleSplitPane(activePaneId, activeTabId, "column", "after"),
      "help.docs": () => openExternalLink("docs"),
      "help.whatsNew": openWhatsNew,
      "help.releaseNotes": () => openExternalLink("releaseNotes"),
      "help.reportIssue": () => openExternalLink("reportIssue"),
      "help.shortcuts": () => setIsShortcutsOpen(true),
    },
  });

  const showPicker = !currentDbId;

  return (
    <MotionConfig reducedMotion={reducedMotion ? "always" : "never"}>
      <ResizeHandles />
      <div className="flex flex-col h-screen w-screen bg-background text-foreground font-sans select-none overflow-hidden">
        <Navbar
          variant={showPicker ? "picker" : "workspace"}
          profiles={profiles}
          folders={folders}
          currentDatabase={currentDatabase}
          environment={currentEnvironment}
          pendingCount={pendingCount}
          connectingId={connectingId}
          onSelectDatabase={(id) => {
            void handleOpenConnection(id);
          }}
          onOpenCommandPalette={() => setIsCommandPaletteOpen(true)}
          onOpenActivityLog={openActivityLog}
          onOpenPendingChanges={pendingChangesAvailable ? openPendingChanges : undefined}
          onOpenNewConnection={() => openNewConnection()}
          onOpenMetrics={relationalConnection ? openMetrics : undefined}
          onOpenSettings={openSettings}
          onOpenWhatsNew={openWhatsNew}
          onBackToConnections={() => {
            void handleBackToConnections();
          }}
          switcherRequest={switcherRequest}
        />

        <div className="relative flex-1 min-h-0 flex flex-col">
          <WorkspaceCoveredContext value={isSettingsOpen}>
            {/* Isolated while covered: its drawers have a higher z-index than Settings. */}
            <div
              inert={isSettingsOpen}
              onFocusCapture={(event) => {
                returnFocusRef.current =
                  workspaceFocusReturner(event.currentTarget, event.target) ??
                  returnFocusRef.current;
              }}
              className={`flex-1 min-h-0 flex flex-col ${isSettingsOpen ? "isolate" : ""}`}
            >
              {showPicker ? (
                <ConnectionPicker
                  ready={bootstrapped}
                  profiles={profiles}
                  folders={folders}
                  connectingId={connectingId}
                  connectError={connectError}
                  loadError={loadError}
                  retryingLoad={isRetryingLoad}
                  onRetryLoad={() => {
                    void retryLoad();
                  }}
                  onSelect={(id) => {
                    void handleOpenConnection(id);
                  }}
                  onDelete={(id) => {
                    void handleDeleteConnection(id);
                  }}
                  onEdit={openEditConnection}
                  onNewConnection={openNewConnection}
                  onCreateFolder={handleCreateFolder}
                  onRenameFolder={(id, name) => {
                    void handleRenameFolder(id, name);
                  }}
                  onDeleteFolder={(id, deleteConnections) => {
                    void handleDeleteFolder(id, deleteConnections);
                  }}
                  onMoveConnection={(id, folderId, beforeId) => {
                    void handleMoveConnection(id, folderId, beforeId);
                  }}
                />
              ) : (
                <div className="flex-1 flex overflow-hidden relative">
                  {currentEnvironment === "production" && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 top-0 z-20 h-0.5 bg-rose-500"
                    />
                  )}
                  {currentDatabase ? (
                    <ErrorBoundary
                      key={currentDatabase.id}
                      source="sidebar"
                      fallback={(props) => (
                        <aside className="w-64 shrink-0 border-r border-border bg-card overflow-auto">
                          <PaneCrashFallback {...props} />
                        </aside>
                      )}
                    >
                      <Sidebar
                        width={sidebarWidth}
                        collapsed={sidebarCollapsed}
                        resizing={sidebarResizing}
                        onToggleCollapsed={toggleSidebar}
                        currentDatabase={currentDatabase}
                        activeTableId={
                          activeTab?.type === "table_data" ||
                          activeTab?.type === "collection_documents"
                            ? activeTab.tableId
                            : undefined
                        }
                        onSelectTableData={handleSelectTableData}
                        onOpenErd={openErd}
                        onOpenPlatformOverview={
                          platformOverviewAvailable ? openPlatformOverview : undefined
                        }
                        onOpenSchemaDesigner={handleEditTableOrView}
                        onNewIndex={handleNewIndex}
                        onImportTable={(table) => void openImport({ kind: "table", table })}
                        onOpenRoutine={handleOpenRoutine}
                        onNewRoutine={openNewRoutineDesigner}
                        onNewView={openNewViewDesigner}
                        onNewBucket={
                          platformOverviewAvailable ? openNewBucket : undefined
                        }
                        routineHandlers={{
                          onOpen: handleOpenRoutine,
                          onEdit: (routine) =>
                            handleOpenRoutine(routine, { edit: true }),
                          onOpenSql: handleOpenRoutineSql,
                          onCopyName: handleCopyRoutineSignature,
                          onDrop: setRoutineToDrop,
                        }}
                        collectionHandlers={{
                          onOpen: handleOpenCollection,
                          onEdit: handleSelectCollectionStructure,
                          onInsertDocument: handleInsertDocumentInCollection,
                          onNewIndex: handleNewCollectionIndex,
                          onImport: (collection) =>
                            void openImport({ kind: "collection", collection }),
                          onEmpty: (collection) =>
                            setCollectionActionConfirm({
                              collection,
                              action: "truncate",
                            }),
                          onDrop: (collection) =>
                            setCollectionActionConfirm({ collection, action: "drop" }),
                        }}
                        onOpenTableSql={handleOpenTableSql}
                        onCopyTableSchema={handleCopyTableSchema}
                        onEmptyTable={(table) =>
                          setTableActionConfirm({ table, action: "truncate" })
                        }
                        onDeleteTable={(table) =>
                          setTableActionConfirm({ table, action: "drop" })
                        }
                        onOpenNewTableModal={openNewTableDesigner}
                        onRefreshSchemas={refreshSchemas}
                        onAddTagToTable={(tableName, tag) => {
                          setDatabases((prev) =>
                            prev.map((db) =>
                              db.id === currentDatabase.id
                                ? {
                                    ...db,
                                    tables: db.tables.map((t) =>
                                      t.name === tableName
                                        ? { ...t, tags: [...t.tags, tag] }
                                        : t,
                                    ),
                                  }
                                : db,
                            ),
                          );
                        }}
                      />
                    </ErrorBoundary>
                  ) : (
                    <aside className="w-64 border-r border-border bg-card" />
                  )}
                  {currentDatabase && !sidebarCollapsed && (
                    <SidebarResizeHandle
                      width={sidebarWidth}
                      onResize={updateSidebarWidth}
                      onReset={() => updateSidebarWidth(DEFAULT_SIDEBAR_WIDTH)}
                      onDragChange={setSidebarResizing}
                    />
                  )}

                  <div className="flex-1 flex flex-col h-full overflow-hidden bg-background">
                    <WorkspacePanes
                      layout={layout}
                      tabs={tabs}
                      focusedPaneId={activePaneId}
                      onFocusPane={setFocusedPaneId}
                      onSelectTab={handleSelectPaneTab}
                      onCloseTab={handleCloseTab}
                      onCloseTabs={handleCloseTabs}
                      onRenameTab={handleRenameTab}
                      onSplitPane={handleSplitPane}
                      onReorderTabs={handleReorderTabs}
                      onOpenNewQueryTab={(paneId) =>
                        handleOpenNewQueryTab(undefined, paneId)
                      }
                      onResizeSplit={handleResizeSplit}
                      renderTabContent={renderTabContent}
                      objectKindOf={(tab) => tabObjectKind(tab, currentDatabase)}
                      isProductionTab={(tab) =>
                        environmentOf(tab.databaseId ?? currentDatabase?.id) ===
                        "production"
                      }
                      paradigm={
                        currentDatabase
                          ? engineMeta(currentDatabase.dialect)?.paradigm
                          : undefined
                      }
                    />
                  </div>

                  {connectingId && (
                    <div
                      role="status"
                      aria-live="polite"
                      className="absolute inset-0 z-20 flex items-center justify-center bg-background/70 backdrop-blur-[1px]"
                    >
                      <div className="flex items-center gap-2.5 rounded-xl border border-border bg-card px-4 py-2.5 text-sm shadow-lg">
                        <Loader2 className="w-4 h-4 animate-spin text-primary" />
                        <span>
                          {rich(
                            "app.connectingTo",
                            {
                              name: (chunk) => (
                                <span className="font-mono font-semibold">
                                  {chunk}
                                </span>
                              ),
                            },
                            {
                              name:
                                profiles.find((p) => p.id === connectingId)?.name ??
                                "…",
                            },
                          )}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </WorkspaceCoveredContext>
          <SettingsPage
            section={settingsSection}
            overlayOpen={isOverlayOpen}
            onSelectSection={selectSettingsSection}
            onClose={closeSettings}
            renderSection={renderSettingsSection}
            scrollerRef={settingsScrollerRef}
          />
        </div>

        {/* Rendered before the palette so it paints on top (equal z-50, no portal). */}
        <ShortcutsModal
          isOpen={isShortcutsOpen}
          groups={shortcutGroups}
          onClose={closeShortcuts}
        />

        <WhatsNewDrawer
          isOpen={whatsNew.isOpen}
          entries={whatsNew.entries}
          since={whatsNew.since}
          onClose={closeWhatsNew}
          onOpenReleaseNotes={() => openExternalLink("releaseNotes")}
        />

        <CommandPalette
          isOpen={isCommandPaletteOpen}
          onClose={() => setIsCommandPaletteOpen(false)}
          databases={databases}
          currentDatabase={currentDatabase}
          savedQueries={shownSavedQueries}
          onSelectTable={handleSelectTableData}
          onSelectQuery={(sql, title) =>
            handleOpenNewQueryTab(sql, undefined, title)
          }
          onOpenErd={relationalConnection ? openErd : undefined}
          onOpenPlatformOverview={
            platformOverviewAvailable ? openPlatformOverview : undefined
          }
          onOpenDashboard={dashboardRef ? openDashboard : undefined}
          onOpenMetrics={relationalConnection ? openMetrics : undefined}
          onOpenActivityLog={openActivityLog}
          onOpenPendingChanges={pendingChangesAvailable ? openPendingChanges : undefined}
          onOpenNewQuery={() => handleOpenNewQueryTab()}
          onSelectRoutine={(routine) => handleOpenRoutine(routine)}
          onNewRoutine={relationalConnection ? openNewRoutineDesigner : undefined}
          onNewView={relationalConnection ? openNewViewDesigner : undefined}
          onNewBucket={platformOverviewAvailable ? openNewBucket : undefined}
          onImport={
            importAvailable
              ? {
                  target: activeCollection ? "importCollection" : "importTable",
                  run: importIntoActiveTab,
                }
              : undefined
          }
          onToggleSidebar={
            currentDatabase
              ? () => {
                  closeSettings();
                  toggleSidebar();
                }
              : undefined
          }
          onOpenSettings={openSettings}
          appearanceCommands={appearanceCommands}
          onSelectDatabase={(dbId) => setCurrentDbId(dbId)}
        />

        <ActivityLogDrawer
          logs={activityLogs}
          isOpen={isActivityLogOpen}
          onClose={() => setIsActivityLogOpen(false)}
        />

        {currentDatabase && (
          <DropRoutineModal
            isOpen={routineToDrop != null}
            dialect={currentDatabase.dialect}
            routine={routineToDrop}
            disabled={currentDatabase.status !== "connected"}
            onClose={() => setRoutineToDrop(null)}
            onStage={stageSchema}
          />
        )}

        <CollectionActionModal
          collection={collectionActionConfirm?.collection ?? null}
          action={collectionActionConfirm?.action ?? "drop"}
          discardsImport={
            collectionActionConfirm !== null &&
            emptyDiscardsImport(
              getPending(collectionActionConfirm.collection.id),
              collectionActionConfirm.action,
            )
          }
          onClose={() => setCollectionActionConfirm(null)}
          onConfirm={handleConfirmCollectionAction}
        />

        <ConfirmTableActionModal
          table={tableActionConfirm?.table ?? null}
          dialect={currentDatabase?.dialect}
          action={tableActionConfirm?.action ?? null}
          discardsImport={
            tableActionConfirm !== null &&
            emptyDiscardsImport(
              getPending(tableActionConfirm.table.id),
              tableActionConfirm.action,
            )
          }
          onClose={() => setTableActionConfirm(null)}
          onConfirm={handleConfirmTableAction}
        />

        <ImportDropOverlay
          findTarget={(id) => {
            const collection = findCollection(id);
            if (collection) return { kind: "collection", collection };
            const table = findTable(id);
            return table ? { kind: "table", table } : null;
          }}
          blockedReason={(target) =>
            importBlockedReason(target, getPending(importTargetId(target)), t)
          }
          open={(target, file) => void openImport(target, file)}
          modalOpen={isOverlayOpen}
          connectionId={currentDbId}
          layout={layout}
        />

        <OverlayPresence isOpen={importRequest !== null}>
          {importRequest && (
            <ImportDialog
              key={importRequest.file.id}
              connectionId={importRequest.connectionId}
              dialect={importRequest.dialect}
              environment={environmentOf(importRequest.connectionId)}
              target={importRequest.target}
              file={importRequest.file}
              blocked={importBlockedReason(
                importRequest.target,
                getPending(importTargetId(importRequest.target)),
                t,
              )}
              onStage={(item) =>
                stageImportedRows(importRequest.connectionId, importRequest.target, item)
              }
              onClose={() => setImportRequest(null)}
            />
          )}
        </OverlayPresence>

        <DestructiveWarningModal
          warning={runWarning}
          onRun={() => runQuestions.answer(true)}
          onCancel={cancelRun}
          onOpenSettings={() => {
            cancelRun();
            openSettingsAt("security");
          }}
          returnFocus={() => returnFocusRef.current?.()}
        />

        <PendingChangesDrawer
          isOpen={isPendingChangesOpen}
          pendingByTable={pendingByTable}
          schemaChanges={currentSchemaChanges}
          tables={pendingTables}
          dialect={currentDatabase?.dialect}
          environment={currentEnvironment}
          changePreview={
            documentConnection
              ? (bundle, ref) =>
                  documentChangePreview(bundle, ref, pendingByTable)
              : undefined
          }
          scriptPreview={
            documentConnection
              ? (bundles) =>
                  documentScriptPreview(
                    bundles,
                    pendingByTable,
                    currentSchemaChanges,
                  )
              : undefined
          }
          formatValue={documentConnection ? (value: unknown) => documentValueLabel(value, t) : undefined}
          applyingKey={applyingChangeKey}
          applyingAll={applyingAllChanges}
          statusMessage={pendingStatus}
          errorMessage={pendingError}
          onClose={() => setIsPendingChangesOpen(false)}
          onApprove={(ref) => {
            void handleApproveChange(ref);
          }}
          onCancel={handleCancelChange}
          onApproveAll={() => {
            void handleApproveAllChanges();
          }}
          onCancelAll={handleCancelAllChanges}
          onApproveSchema={(key) => {
            void handleApproveSchemaChange(key);
          }}
          onCancelSchema={handleCancelSchemaChange}
          initialConfirm={pendingConfirm}
        />

        <ConnectionModal
          isOpen={isConnectionModalOpen}
          editingProfile={editingProfile}
          folders={folders}
          defaultFolderId={defaultFolderId}
          keychainEnabled={appSettings.keychainEnabled}
          onClose={closeConnectionModal}
          onTest={(input) => checkingHostKey(() => connectionsTest(input))}
          onSave={handleSaveConnection}
          onEnableKeychain={() => handleToggleKeychain(true)}
          onPickPrivateKey={() => sshPickPrivateKey(t('lib.dialogs.sshKeyTitle'))}
        />

        {/* After the connection form, whose test can raise the question. */}
        <SshHostKeyModal
          question={hostKeyQuestion}
          onTrust={trustHostKey}
          onCancel={refuseHostKey}
        />
        <AnimatePresence>
          {shouldShowUpdateBanner(updateStatus, dismissedUpdateVersion) ? (
            <UpdateBanner
              key="update-banner"
              status={updateStatus}
              hasUnsavedChanges={
                hasAnyPending(pendingByConnection) || schemaQueue.length > 0
              }
              onRestart={restartToUpdate}
              onRetry={checkForAppUpdateManually}
              onLater={() => {
                if (updateStatus.phase === "ready") {
                  setDismissedUpdateVersion(updateStatus.version);
                } else {
                  setUpdateStatus(IDLE_UPDATE_STATUS);
                }
              }}
            />
          ) : null}
        </AnimatePresence>
        <Toaster aboveFooter={isPendingChangesOpen} />
      </div>
    </MotionConfig>
  );
}
