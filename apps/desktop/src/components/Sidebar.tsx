import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import {
  Table as TableIcon,
  Eye,
  Search,
  Plus,
  RefreshCw,
  Network,
  FolderTree,
  ChevronRight,
  SquareFunction,
  Workflow,
  PanelLeftClose,
  PanelLeftOpen,
  Lock,
  LayoutDashboard,
} from 'lucide-react';
import { CollectionSchema, DatabaseSchema, RoutineDefinition, TableSchema } from '../types';
import { dialectModule, engineMeta } from '@db/database';
import { CollectionList } from './DocumentView/CollectionList';
import { collectionDatabases, filterCollections } from '../lib/document/explorer';
import { filterRoutines } from '../lib/routineTabs';
import { routineMenuItems, type RoutineMenuHandlers } from './routineMenu';
import { createMenuItems } from './createMenu';
import { useI18n } from '../i18n';
import { tableStatParts } from '../lib/format';
import { explorerListMode } from '../lib/explorerList';
import {
  hasNoOwnTables,
  inScope,
  resolveSchemaScope,
  rowSecurityBadge,
  schemaFromSelectValue,
  managedByMessage,
  schemaScopeOptions,
  schemaSelectValue,
  type SchemaScope,
} from '../lib/schemaScope';
import { Select } from './ui/Select';
import { ContextMenu } from './ui/ContextMenu';
import { EngineLogo } from './icons/EngineLogo';
import { RowMenuButton } from './ui/RowMenuButton';
import {
  tableManagementMenuItems,
  type CollectionMenuHandlers,
  type TableManagementHandlers,
} from './tableManagementMenu';
import { tableMatchesSearch } from '../lib/tableSearch';
import { shortcutLabel } from '../lib/commands/shortcutLabel';
import { COLLAPSED_SIDEBAR_WIDTH, DEFAULT_SIDEBAR_WIDTH } from '../lib/sidebarLayout';

const TOGGLE_SIDEBAR_SHORTCUT = shortcutLabel('view.toggleSidebar');
const PLATFORM_SHORTCUT = shortcutLabel('view.platform');
const RAIL_BUTTON_CLASS =
  'p-2 rounded-md bg-muted hover:bg-accent text-primary border border-sidebar-border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-muted';

function ManagedLock({ label }: { label: string }) {
  return (
    <span className="shrink-0 text-muted-foreground" title={label} aria-label={label}>
      <Lock className="w-3 h-3" />
    </span>
  );
}

const EXPLORER_SKELETON_COUNT = 7;
const EXPLORER_SKELETON_NAME_WIDTHS = [
  'w-[62%]',
  'w-[48%]',
  'w-[70%]',
  'w-[54%]',
  'w-[40%]',
  'w-[58%]',
  'w-[66%]',
];
const EXPLORER_SKELETON_STAT_WIDTHS = [
  'w-[36%]',
  'w-[28%]',
  'w-[44%]',
  'w-[32%]',
  'w-[24%]',
  'w-[40%]',
  'w-[30%]',
];

interface SidebarProps {
  width?: number;
  collapsed?: boolean;
  /** True while the edge is being dragged, so the width follows the pointer without easing. */
  resizing?: boolean;
  onToggleCollapsed?: () => void;
  currentDatabase: DatabaseSchema;
  activeTableId?: string;
  onSelectTableData: (table: TableSchema) => void;
  onOpenErd: () => void;
  /** Absent when the connection has no platform overview. */
  onOpenPlatformOverview?: () => void;
  onOpenSchemaDesigner?: (table: TableSchema) => void;
  onNewIndex?: (table: TableSchema) => void;
  onImportTable?: (table: TableSchema) => void;
  onOpenRoutine?: (routine: RoutineDefinition) => void;
  routineHandlers?: RoutineMenuHandlers;
  onNewRoutine?: () => void;
  onNewView?: () => void;
  onNewBucket?: () => void;
  onOpenNewTableModal?: () => void;
  onRefreshSchemas?: () => void | Promise<void>;
  onAddTagToTable?: (tableName: string, tag: string) => void;
  onOpenTableSql: (table: TableSchema) => void;
  onCopyTableSchema: (table: TableSchema) => void;
  onEmptyTable: (table: TableSchema) => void;
  onDeleteTable: (table: TableSchema) => void;
  collectionHandlers?: CollectionMenuHandlers;
}

export const Sidebar: React.FC<SidebarProps> = ({
  width = DEFAULT_SIDEBAR_WIDTH,
  collapsed = false,
  resizing = false,
  onToggleCollapsed,
  currentDatabase,
  activeTableId,
  onSelectTableData,
  onOpenErd,
  onOpenPlatformOverview,
  onOpenSchemaDesigner,
  onNewIndex,
  onImportTable,
  onOpenRoutine,
  routineHandlers,
  onNewRoutine,
  onNewView,
  onNewBucket,
  onOpenNewTableModal,
  onRefreshSchemas,
  onAddTagToTable,
  onOpenTableSql,
  onCopyTableSchema,
  onEmptyTable,
  onDeleteTable,
  collectionHandlers,
}) => {
  const { t, format, systemFormat } = useI18n();
  const [searchTerm, setSearchTerm] = useState('');
  const [refreshingSchemas, setRefreshingSchemas] = useState(false);
  const [selectedTag, setSelectedTag] = useState<string>('ALL');
  const [selectedScope, setSelectedScope] = useState<SchemaScope | null>(null);
  const [selectedDatabase, setSelectedDatabase] = useState<string>('ALL');
  const [tagInputTable, setTagInputTable] = useState<string | null>(null);
  const [newTagText, setNewTagText] = useState('');
  const [menu, setMenu] = useState<{ x: number; y: number; table: TableSchema } | null>(
    null
  );
  const [routineMenu, setRoutineMenu] = useState<{
    x: number;
    y: number;
    routine: RoutineDefinition;
  } | null>(null);
  const [routinesOpen, setRoutinesOpen] = useState(true);
  const [createMenu, setCreateMenu] = useState<{ x: number; y: number } | null>(null);
  const routines = currentDatabase.routines ?? [];
  const meta = engineMeta(currentDatabase.dialect);
  const isDocument = meta?.paradigm === 'document' && collectionHandlers != null;
  // Tables, schemas, tags, routines, Create and the ERD are relational; another paradigm gets none of them.
  const isRelational = meta?.paradigm === 'relational';
  const nouns = meta?.nouns;
  const searchRef = useRef<HTMLInputElement>(null);
  const focusSearchOnExpand = useRef(false);

  useEffect(() => {
    if (collapsed || !focusSearchOnExpand.current) return;
    focusSearchOnExpand.current = false;
    searchRef.current?.focus();
  }, [collapsed]);

  const refreshSchemas = () => {
    if (refreshingSchemas) return;
    setRefreshingSchemas(true);
    void Promise.resolve(onRefreshSchemas?.()).finally(() => {
      setRefreshingSchemas(false);
    });
  };

  const toggleCreateMenu = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (createMenu) {
      setCreateMenu(null);
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    setCreateMenu({ x: rect.left, y: rect.bottom + 4 });
  };

  const expandToSearch = () => {
    focusSearchOnExpand.current = true;
    onToggleCollapsed?.();
  };

  const allTags = Array.from(
    new Set(currentDatabase.tables.flatMap((item) => item.tags))
  );
  const schemaObjects = [...currentDatabase.tables, ...routines];
  const scope = resolveSchemaScope(selectedScope, schemaObjects);
  const scopeOptions = schemaScopeOptions(schemaObjects, t, meta?.label ?? currentDatabase.dialect);
  const schemaCount = new Set(schemaObjects.map((item) => item.schema)).size;
  const hasManagedSchemas = schemaObjects.some((item) => item.managed);
  const defaultSchema = dialectModule(currentDatabase.dialect)?.defaultSchema ?? '';

  const filteredTables = currentDatabase.tables.filter((table) => {
    const matchesSearch = tableMatchesSearch(table.name, searchTerm);
    const matchesTag =
      selectedTag === 'ALL' || table.tags.includes(selectedTag);
    return matchesSearch && matchesTag && inScope(scope, table);
  });
  const filteredCollections = isDocument
    ? filterCollections(currentDatabase.collections ?? [], {
        search: searchTerm,
        database: selectedDatabase,
      })
    : [];
  const documentDatabases = isDocument ? collectionDatabases(currentDatabase) : [];
  const listMode = explorerListMode(
    refreshingSchemas,
    isDocument ? filteredCollections.length : filteredTables.length,
  );
  const filteredRoutines = filterRoutines(
    routines.filter((routine) => inScope(scope, routine)),
    { search: searchTerm, schema: 'ALL' },
  );

  const handleAddTagSubmit = (e: React.FormEvent, tableName: string) => {
    e.preventDefault();
    if (newTagText.trim()) {
      onAddTagToTable?.(tableName, newTagText.trim());
      setNewTagText('');
      setTagInputTable(null);
    }
  };

  const tableHandlers: TableManagementHandlers = {
    onOpen: onSelectTableData,
    onOpenSql: onOpenTableSql,
    onEdit: onOpenSchemaDesigner,
    onNewIndex,
    onImport: onImportTable,
    onCopySchema: onCopyTableSchema,
    onEmpty: onEmptyTable,
    onDelete: onDeleteTable,
  };

  return (
    <aside
      aria-label={t('shell.sidebar.label')}
      data-collapsed={collapsed}
      style={{
        width: collapsed ? COLLAPSED_SIDEBAR_WIDTH : width,
        transition: resizing ? 'none' : 'width var(--motion-slow) var(--ease-out)',
      }}
      className={`relative bg-sidebar flex flex-col h-full select-none shrink-0 overflow-hidden text-sidebar-foreground ${
        collapsed ? 'border-r border-sidebar-border' : ''
      }`}
    >
      {/* Both layers stay mounted and cross-fade, so filters survive a collapse. */}
      <div
        inert={collapsed}
        style={{
          width,
          opacity: collapsed ? 0 : 1,
          transition: resizing ? 'none' : 'opacity var(--motion-base) var(--ease-out)',
        }}
        className="absolute inset-y-0 left-0 flex flex-col"
      >
      <div className="p-3 border-b border-sidebar-border flex flex-col gap-2.5 bg-background/40">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 text-xs font-semibold text-sidebar-foreground tracking-wider uppercase">
            <FolderTree className="w-3.5 h-3.5 shrink-0 text-primary" />
            <span className="truncate">{t('shell.sidebar.title')}</span>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={refreshSchemas}
              disabled={refreshingSchemas}
              title={t('shell.sidebar.refresh')}
              aria-label={t('shell.sidebar.refresh')}
              className="p-1 rounded-md bg-muted hover:bg-accent text-primary border border-sidebar-border transition-colors disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-muted"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingSchemas ? 'animate-spin' : ''}`} />
            </button>
            {isRelational && (
              <button
                type="button"
                title={t('shell.sidebar.create')}
                aria-label={t('shell.sidebar.createAria')}
                aria-haspopup="menu"
                aria-expanded={createMenu != null}
                data-menu-trigger
                onClick={toggleCreateMenu}
                className={`p-1 rounded-md hover:bg-accent text-primary border border-sidebar-border transition-colors ${
                  createMenu ? 'bg-accent' : 'bg-muted'
                }`}
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            )}
            {isDocument && onOpenNewTableModal && (
              <button
                type="button"
                title={t('shell.sidebar.newCollectionTitle', { shortcut: shortcutLabel('file.newTable') })}
                aria-label={t('shell.sidebar.newCollection')}
                onClick={onOpenNewTableModal}
                disabled={currentDatabase.status !== 'connected'}
                className="p-1 rounded-md bg-muted hover:bg-accent text-primary border border-sidebar-border transition-colors disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-muted"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            )}
            {onToggleCollapsed && (
              <button
                type="button"
                onClick={onToggleCollapsed}
                title={t('shell.sidebar.collapseTitle', { shortcut: TOGGLE_SIDEBAR_SHORTCUT })}
                aria-label={t('shell.sidebar.collapse')}
                className="p-1 rounded-md bg-muted hover:bg-accent text-primary border border-sidebar-border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
              >
                <PanelLeftClose className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
          <input
            ref={searchRef}
            type="text"
            placeholder={
              isDocument && nouns
                ? t('shell.sidebar.filterCollections')
                : routines.length > 0
                  ? t('shell.sidebar.filterTablesFunctions')
                  : t('shell.sidebar.filterTables')
            }
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-8 pr-3 py-1.5 bg-background border border-sidebar-border rounded-lg text-xs text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary font-mono placeholder:font-label transition-all"
          />
        </div>

        {isDocument && nouns && documentDatabases.length > 1 && (
          <Select
            size="sm"
            value={selectedDatabase}
            onChange={setSelectedDatabase}
            aria-label={t('shell.sidebar.database')}
            options={[
              { value: 'ALL', label: t('shell.sidebar.allDatabases') },
              ...documentDatabases.map((name) => ({ value: name, label: name })),
            ]}
          />
        )}

        {isRelational && (schemaCount > 1 || hasManagedSchemas) && (
          <Select
            size="sm"
            value={schemaSelectValue(scope)}
            onChange={(value) => setSelectedScope(schemaFromSelectValue(value))}
            aria-label={t('shell.sidebar.schema')}
            options={scopeOptions}
          />
        )}

        {isRelational && allTags.length > 0 && (
          <div className="flex items-center gap-1 overflow-x-auto pb-1 scrollbar-always">
            <button
              onClick={() => setSelectedTag('ALL')}
              className={`px-2 py-0.5 rounded-full text-[0.625rem] font-medium transition-colors shrink-0 ${
                selectedTag === 'ALL'
                  ? 'bg-primary text-primary-foreground font-semibold'
                  : 'bg-muted text-muted-foreground hover:text-foreground'
              }`}
            >
              {t('shell.sidebar.all')}
            </button>
            {allTags.map((tag) => (
              <button
                key={tag}
                onClick={() => setSelectedTag(tag)}
                className={`px-2 py-0.5 rounded-full text-[0.625rem] font-medium transition-colors shrink-0 flex items-center gap-1 ${
                  selectedTag === tag
                    ? 'bg-primary text-primary-foreground font-semibold'
                    : 'bg-muted text-muted-foreground hover:text-foreground border border-sidebar-border'
                }`}
              >
                <span>{tag}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div
        className="flex-1 overflow-y-auto p-2 space-y-1"
        aria-busy={listMode === 'skeleton'}
        aria-label={listMode === 'skeleton' ? t('shell.sidebar.loading') : undefined}
      >
        <div className="px-2 py-1 flex items-center justify-between text-[0.625rem] font-bold uppercase tracking-wider text-muted-foreground font-label">
          <span className="flex items-center gap-1.5">
            {isDocument && nouns ? t('shell.sidebar.collections') : t('shell.sidebar.tablesAndViews')}
            {listMode === 'skeleton' ? (
              <span className="table-skeleton-bar inline-block h-2.5 w-5" />
            ) : (
              <span className="font-mono">({isDocument ? filteredCollections.length : filteredTables.length})</span>
            )}
          </span>
          <EngineLogo dialect={currentDatabase.dialect} className="w-3.5 h-3.5" />
        </div>

        {listMode === 'skeleton' ? (
          <ExplorerListSkeleton />
        ) : isDocument && collectionHandlers ? (
          <CollectionList
            collections={filteredCollections}
            activeId={activeTableId}
            showDatabase={selectedDatabase === 'ALL' && documentDatabases.length > 1}
            disabled={currentDatabase.status !== 'connected'}
            handlers={collectionHandlers}
          />
        ) : (
          filteredTables.map((table) => {
            const isActive = table.id === activeTableId;
            const stats = tableStatParts(table, t, format, systemFormat);
            return (
              <div
                key={table.id}
                className={`group relative rounded-lg border transition-all ${
                  isActive
                    ? 'bg-primary/20 border-primary/50 text-primary font-medium'
                    : 'bg-card/40 border-sidebar-border hover:bg-accent/60 text-card-foreground'
                }`}
                onContextMenu={(event) => {
                  event.preventDefault();
                  setMenu({ x: event.clientX, y: event.clientY, table });
                }}
              >
                <div
                  onClick={() => onSelectTableData(table)}
                  className="p-2 pr-8 cursor-pointer flex items-center justify-between"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {table.isView ? (
                      <Eye className="w-4 h-4 shrink-0 text-amber-400" />
                    ) : (
                      <TableIcon className="w-4 h-4 shrink-0 text-primary" />
                    )}

                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-xs font-medium truncate text-foreground">
                          {table.name}
                        </span>
                        {table.managed && <ManagedLock label={managedByMessage(currentDatabase.dialect, t)} />}
                        {table.isView && (
                          <span className="text-[0.5625rem] px-1 py-0.2 rounded bg-amber-500/10 text-amber-400 border border-amber-500/30 uppercase font-bold">
                            {t('shell.sidebar.viewBadge')}
                          </span>
                        )}
                        {rowSecurityBadge(table, defaultSchema) && (
                          <span
                            className="shrink-0 text-[0.5625rem] px-1 py-0.2 rounded bg-rose-500/10 text-rose-400 border border-rose-500/30 uppercase font-bold"
                            title={t('shell.sidebar.rlsOffTitle')}
                          >
                            {t('shell.sidebar.rlsOffBadge')}
                          </span>
                        )}
                      </div>
                      {stats.length > 0 && (
                        <div className="flex items-center gap-2 text-[0.625rem] text-muted-foreground font-mono">
                          {stats.join(' • ')}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
                <RowMenuButton
                  label={t(table.isView ? 'shell.sidebar.viewActions' : 'shell.sidebar.tableActions', { name: table.name })}
                  open={menu?.table.id === table.id}
                  onOpen={(x, y) => setMenu({ x, y, table })}
                  onClose={() => setMenu(null)}
                />
              </div>
            );
          })
        )}

        {listMode === 'empty' && (
          <div className="text-center py-8 px-4 text-xs text-muted-foreground">
            {isDocument && nouns
              ? searchTerm
                ? t('shell.sidebar.emptyCollectionsSearch', { search: searchTerm })
                : t('shell.sidebar.emptyCollections')
              : hasNoOwnTables(scope, currentDatabase.tables, searchTerm)
                ? t('shell.sidebar.emptyUserSchemas')
                : t('shell.sidebar.emptyTablesSearch', { search: searchTerm })}
          </div>
        )}

        {isRelational && listMode !== 'skeleton' && (routines.length > 0 || onNewRoutine) && (
          <div className="pt-2">
            <div className="px-2 py-1 flex items-center justify-between text-[0.625rem] font-bold uppercase tracking-wider text-muted-foreground font-label">
              <button
                type="button"
                onClick={() => setRoutinesOpen((open) => !open)}
                aria-expanded={routinesOpen}
                className="flex items-center gap-1 hover:text-foreground transition-colors"
              >
                <ChevronRight
                  className={`w-3 h-3 transition-transform ${routinesOpen ? 'rotate-90' : ''}`}
                />
                {t('shell.sidebar.functions')}
                <span className="font-mono">({filteredRoutines.length})</span>
              </button>
              {onNewRoutine && (
                <button
                  type="button"
                  onClick={onNewRoutine}
                  title={t('shell.sidebar.createFunction')}
                  aria-label={t('shell.sidebar.createFunctionAria')}
                  className="p-0.5 rounded hover:bg-accent text-primary transition-colors"
                >
                  <Plus className="w-3 h-3" />
                </button>
              )}
            </div>
            {routinesOpen && (
              <div className="space-y-1">
                {filteredRoutines.map((routine) => (
                  <div
                    key={routine.id}
                    title={`${routine.schema}.${routine.name}(${routine.identityArguments})`}
                    className="group relative rounded-lg border bg-card/40 border-sidebar-border hover:bg-accent/60 text-card-foreground transition-all"
                    onContextMenu={(event) => {
                      event.preventDefault();
                      setRoutineMenu({ x: event.clientX, y: event.clientY, routine });
                    }}
                  >
                    <div
                      onClick={() => onOpenRoutine?.(routine)}
                      className="p-2 pr-8 cursor-pointer flex items-center gap-2.5 min-w-0"
                    >
                      {routine.kind === 'procedure' ? (
                        <Workflow className="w-4 h-4 shrink-0 text-sky-400" />
                      ) : (
                        <SquareFunction className="w-4 h-4 shrink-0 text-sky-400" />
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-xs font-medium truncate text-foreground">
                            {routine.name}
                            <span className="text-muted-foreground">
                              ({routine.parameters.filter((p) => p.mode !== 'out' && p.mode !== 'table').length})
                            </span>
                          </span>
                          {routine.managed && <ManagedLock label={managedByMessage(currentDatabase.dialect, t)} />}
                        </div>
                        <div className="text-[0.625rem] text-muted-foreground font-mono truncate">
                          {[
                            routine.kind === 'procedure' ? t('shell.sidebar.procedureKind') : routine.returnType ?? '',
                            routine.language,
                            typeof scope === 'string' && schemaCount > 1 ? routine.schema : '',
                          ]
                            .filter(Boolean)
                            .join(' • ')}
                        </div>
                      </div>
                    </div>
                    {routineHandlers && (
                      <RowMenuButton
                        label={t(routine.kind === 'procedure' ? 'shell.sidebar.procedureActions' : 'shell.sidebar.functionActions', { name: routine.name })}
                        open={routineMenu?.routine.id === routine.id}
                        onOpen={(x, y) => setRoutineMenu({ x, y, routine })}
                        onClose={() => setRoutineMenu(null)}
                      />
                    )}
                  </div>
                ))}
                {filteredRoutines.length === 0 && (
                  <div className="text-center py-3 px-4 text-[0.6875rem] text-muted-foreground">
                    {searchTerm ? t('shell.sidebar.noFunctionsSearch', { search: searchTerm }) : t('shell.sidebar.noFunctions')}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {isRelational && (
        <div className="p-2 border-t border-sidebar-border bg-background/50 space-y-1">
          <button
            onClick={onOpenErd}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg bg-primary/10 hover:bg-primary/20 text-primary border border-primary/20 text-xs font-medium transition-colors"
          >
            <Network className="w-4 h-4" />
            <span>{t('shell.sidebar.erd')}</span>
          </button>
          {onOpenPlatformOverview && (
            <button
              type="button"
              onClick={onOpenPlatformOverview}
              title={t('shell.sidebar.overviewTitle', { shortcut: PLATFORM_SHORTCUT })}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-lg bg-primary/10 hover:bg-primary/20 text-primary border border-primary/20 text-xs font-medium transition-colors"
            >
              <LayoutDashboard className="w-4 h-4 shrink-0" />
              <span className="min-w-0 truncate">{t('shell.sidebar.overview')}</span>
              <kbd className="ml-auto shrink-0 text-[0.625rem] font-mono dark:opacity-70">{PLATFORM_SHORTCUT}</kbd>
            </button>
          )}
        </div>
      )}
      </div>

      <div
        inert={!collapsed}
        style={{
          width: COLLAPSED_SIDEBAR_WIDTH,
          opacity: collapsed ? 1 : 0,
          transition: resizing ? 'none' : 'opacity var(--motion-base) var(--ease-out)',
        }}
        className="absolute inset-y-0 left-0 flex flex-col items-center gap-2 py-3"
      >
        {onToggleCollapsed && (
          <button
            type="button"
            onClick={onToggleCollapsed}
            title={t('shell.sidebar.expandTitle', { shortcut: TOGGLE_SIDEBAR_SHORTCUT })}
            aria-label={t('shell.sidebar.expand')}
            className={RAIL_BUTTON_CLASS}
          >
            <PanelLeftOpen className="w-4 h-4" />
          </button>
        )}
        <button
          type="button"
          onClick={expandToSearch}
          title={t('shell.sidebar.searchTables')}
          aria-label={t('shell.sidebar.searchTables')}
          className={RAIL_BUTTON_CLASS}
        >
          <Search className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={refreshSchemas}
          disabled={refreshingSchemas}
          title={t('shell.sidebar.refresh')}
          aria-label={t('shell.sidebar.refresh')}
          className={RAIL_BUTTON_CLASS}
        >
          <RefreshCw className={`w-4 h-4 ${refreshingSchemas ? 'animate-spin' : ''}`} />
        </button>
        {isRelational && (
          <button
            type="button"
            title={t('shell.sidebar.create')}
            aria-label={t('shell.sidebar.createAria')}
            aria-haspopup="menu"
            aria-expanded={createMenu != null}
            data-menu-trigger
            onClick={toggleCreateMenu}
            className={`${RAIL_BUTTON_CLASS} ${createMenu ? 'bg-accent' : ''}`}
          >
            <Plus className="w-4 h-4" />
          </button>
        )}
        {isRelational && (
          <button
            type="button"
            onClick={onOpenErd}
            title={t('shell.sidebar.erd')}
            aria-label={t('shell.sidebar.erd')}
            className="mt-auto p-2 rounded-md bg-primary/10 hover:bg-primary/20 text-primary border border-primary/20 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
          >
            <Network className="w-4 h-4" />
          </button>
        )}
        {onOpenPlatformOverview && (
          <button
            type="button"
            onClick={onOpenPlatformOverview}
            title={t('shell.sidebar.overviewTitle', { shortcut: PLATFORM_SHORTCUT })}
            aria-label={t('shell.sidebar.overview')}
            className="p-2 rounded-md bg-primary/10 hover:bg-primary/20 text-primary border border-primary/20 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
          >
            <LayoutDashboard className="w-4 h-4" />
          </button>
        )}
      </div>
      <AnimatePresence>
      {menu && (
        <ContextMenu
          key={`${menu.x}:${menu.y}`}
          x={menu.x}
          y={menu.y}
          items={tableManagementMenuItems(t, menu.table, tableHandlers)}
          onClose={() => setMenu(null)}
        />
      )}
      </AnimatePresence>
      <AnimatePresence>
      {createMenu && (
        <ContextMenu
          key={`create:${createMenu.x}:${createMenu.y}`}
          x={createMenu.x}
          y={createMenu.y}
          items={createMenuItems(t, {
            onNewTable: onOpenNewTableModal,
            onNewView,
            onNewFunction: onNewRoutine,
            onNewBucket,
          })}
          onClose={() => setCreateMenu(null)}
        />
      )}
      </AnimatePresence>
      <AnimatePresence>
      {routineMenu && routineHandlers && (
        <ContextMenu
          key={`${routineMenu.x}:${routineMenu.y}`}
          x={routineMenu.x}
          y={routineMenu.y}
          items={routineMenuItems(t, routineMenu.routine, routineHandlers, {
            disabled: currentDatabase.status !== 'connected',
          })}
          onClose={() => setRoutineMenu(null)}
        />
      )}
      </AnimatePresence>
    </aside>
  );
};

function ExplorerListSkeleton() {
  return (
    <div className="space-y-1" aria-hidden>
      {Array.from({ length: EXPLORER_SKELETON_COUNT }, (_, i) => (
        <div
          key={i}
          className="rounded-lg border border-sidebar-border bg-card/40 p-2 flex items-center gap-2.5"
        >
          <span className="table-skeleton-bar block h-4 w-4 rounded shrink-0" />
          <div className="min-w-0 flex-1 space-y-1.5 py-0.5">
            <span
              className={`table-skeleton-bar block h-3 ${EXPLORER_SKELETON_NAME_WIDTHS[i]}`}
            />
            <span
              className={`table-skeleton-bar block h-2 ${EXPLORER_SKELETON_STAT_WIDTHS[i]}`}
            />
          </div>
        </div>
      ))}
    </div>
  );
}
