import React, { useEffect, useMemo, useRef, useState } from 'react';
import { OverlayPresence } from './ui/OverlayPresence';
import { useIsPresent } from 'motion/react';
import { Modal, ModalPanel } from './ui/Modal';
import {
  Search,
  Table,
  Code,
  Network,
  Activity,
  Logs,
  Sparkles,
  ArrowRight,
  X,
  ListChecks,
  SquareFunction,
  Workflow,
  ExternalLink,
  FileInput,
  Eye,
  HardDrive,
  PanelLeft,
  LayoutDashboard,
  AArrowDown,
  AArrowUp,
  ALargeSmall,
  Palette,
  Plus,
  RotateCcw,
  SunMoon,
  Settings,
} from 'lucide-react';
import { DatabaseSchema, RoutineDefinition, TableSchema, SavedQuery } from '../types';
import { knownRowCount } from '../lib/format';
import { shortcutLabel } from '../lib/commands/shortcutLabel';
import { useI18n } from '../i18n';

const MOD_K = shortcutLabel('view.palette');

const APPEARANCE_ACTIONS = [
  { command: 'app.themes', action: 'themes', icon: Palette },
  { command: 'file.newTheme', action: 'newTheme', icon: Plus },
  { command: 'view.toggleTheme', action: 'toggleTheme', icon: SunMoon },
  { command: 'view.textLarger', action: 'textLarger', icon: AArrowUp },
  { command: 'view.textSmaller', action: 'textSmaller', icon: AArrowDown },
  { command: 'view.textReset', action: 'textReset', icon: ALargeSmall },
  { command: 'view.resetAppearance', action: 'resetAppearance', icon: RotateCcw },
] as const;

type AppearanceCommandId = (typeof APPEARANCE_ACTIONS)[number]['command'];

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  databases: DatabaseSchema[];
  currentDatabase: DatabaseSchema | null;
  savedQueries: SavedQuery[];
  onSelectTable: (table: TableSchema) => void;
  onSelectQuery: (sql: string, title?: string) => void;
  /** The relational-only actions are omitted for other paradigms, which hides them. */
  onOpenErd?: () => void;
  onOpenMetrics?: () => void;
  onOpenPlatformOverview?: () => void;
  onOpenDashboard?: () => void;
  onOpenActivityLog: () => void;
  onOpenPendingChanges?: () => void;
  onOpenNewQuery: () => void;
  onSelectRoutine?: (routine: RoutineDefinition) => void;
  onNewRoutine?: () => void;
  onNewView?: () => void;
  onNewBucket?: () => void;
  onImport?: { target: 'importTable' | 'importCollection'; run: () => void };
  onToggleSidebar?: () => void;
  onOpenSettings: () => void;
  appearanceCommands: Record<AppearanceCommandId, () => void>;
  onSelectDatabase: (dbId: string) => void;
}

type PaletteItem = {
  id: string;
  run: () => void;
};

const CommandPaletteBody: React.FC<CommandPaletteProps> = ({
  isOpen,
  onClose,
  currentDatabase,
  savedQueries,
  onSelectTable,
  onSelectQuery,
  onOpenErd,
  onOpenMetrics,
  onOpenPlatformOverview,
  onOpenDashboard,
  onOpenActivityLog,
  onOpenPendingChanges,
  onOpenNewQuery,
  onSelectRoutine,
  onNewRoutine,
  onNewView,
  onNewBucket,
  onImport,
  onToggleSidebar,
  onOpenSettings,
  appearanceCommands,
}) => {
  const { t, systemFormat } = useI18n();
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const selectedRef = useRef<HTMLButtonElement>(null);
  const selectedIndexRef = useRef(0);
  const itemsRef = useRef<PaletteItem[]>([]);

  const normalizedQuery = query.trim().toLowerCase();
  const matches = (value: string) =>
    !normalizedQuery || value.toLowerCase().includes(normalizedQuery);

  const quickActions = useMemo(
    () =>
      [
        {
          id: 'action-new-query',
          label: t('palette.actions.newQuery'),
          icon: Code,
          iconClass: 'text-primary',
          shortcut: shortcutLabel('file.newQuery'),
          run: () => {
            onOpenNewQuery();
            onClose();
          },
        },
        ...(onNewView
          ? [
              {
                id: 'action-new-view',
                label: t('palette.actions.newView'),
                icon: Eye,
                iconClass: 'text-amber-400',
                shortcut: shortcutLabel('file.newView'),
                run: () => {
                  onNewView();
                  onClose();
                },
              },
            ]
          : []),
        ...(onNewRoutine
          ? [
              {
                id: 'action-new-function',
                label: t('palette.actions.newFunction'),
                icon: SquareFunction,
                iconClass: 'text-sky-400',
                shortcut: shortcutLabel('file.newFunction'),
                run: () => {
                  onNewRoutine();
                  onClose();
                },
              },
            ]
          : []),
        ...(onNewBucket
          ? [
              {
                id: 'action-new-bucket',
                label: t('palette.actions.newBucket'),
                icon: HardDrive,
                iconClass: 'text-purple-400',
                shortcut: shortcutLabel('file.newBucket'),
                run: () => {
                  onNewBucket();
                  onClose();
                },
              },
            ]
          : []),
        ...(onImport
          ? [
              {
                id: 'action-import',
                label: t(`palette.actions.${onImport.target}`),
                icon: FileInput,
                iconClass: 'text-emerald-400',
                shortcut: shortcutLabel('file.import'),
                run: () => {
                  onImport.run();
                  onClose();
                },
              },
            ]
          : []),
        ...(onToggleSidebar
          ? [
              {
                id: 'action-toggle-sidebar',
                label: t('palette.actions.toggleSidebar'),
                icon: PanelLeft,
                iconClass: 'text-primary',
                shortcut: shortcutLabel('view.toggleSidebar'),
                run: () => {
                  onToggleSidebar();
                  onClose();
                },
              },
            ]
          : []),
        ...(onOpenPlatformOverview
          ? [
              {
                id: 'action-platform',
                label: t('palette.actions.platform'),
                icon: LayoutDashboard,
                iconClass: 'text-emerald-400',
                shortcut: shortcutLabel('view.platform'),
                run: () => {
                  onOpenPlatformOverview();
                  onClose();
                },
              },
            ]
          : []),
        ...(onOpenDashboard
          ? [
              {
                id: 'action-dashboard',
                label: t('palette.actions.dashboard'),
                icon: ExternalLink,
                iconClass: 'text-emerald-400',
                shortcut: shortcutLabel('view.dashboard'),
                run: () => {
                  onOpenDashboard();
                  onClose();
                },
              },
            ]
          : []),
        ...(onOpenErd
          ? [
              {
                id: 'action-erd',
                label: t('palette.actions.erd'),
                icon: Network,
                iconClass: 'text-primary',
                run: () => {
                  onOpenErd();
                  onClose();
                },
              },
            ]
          : []),
        ...(onOpenMetrics
          ? [
              {
                id: 'action-metrics',
                label: t('palette.actions.metrics'),
                icon: Activity,
                iconClass: 'text-emerald-400',
                run: () => {
                  onOpenMetrics();
                  onClose();
                },
              },
            ]
          : []),
        ...(onOpenPendingChanges
          ? [
              {
                id: 'action-pending',
                label: t('palette.actions.pending'),
                icon: ListChecks,
                iconClass: 'text-amber-400',
                run: () => {
                  onOpenPendingChanges();
                  onClose();
                },
              },
            ]
          : []),
        {
          id: 'action-activity',
          label: t('palette.actions.activity'),
          icon: Logs,
          iconClass: 'text-secondary',
          run: () => {
            onOpenActivityLog();
            onClose();
          },
        },
        {
          id: 'action-settings',
          label: t('palette.actions.settings'),
          icon: Settings,
          iconClass: 'text-muted-foreground',
          shortcut: shortcutLabel('app.settings'),
          run: () => {
            onOpenSettings();
            onClose();
          },
        },
        ...APPEARANCE_ACTIONS.map(({ command, action, icon }) => ({
          id: `action-${command}`,
          label: t(`palette.actions.${action}`),
          icon,
          iconClass: 'text-muted-foreground',
          shortcut: shortcutLabel(command),
          run: () => {
            appearanceCommands[command]();
            onClose();
          },
        })),
      ].filter((action) => matches(action.label)),
    [
      t,
      normalizedQuery,
      onClose,
      onOpenActivityLog,
      onOpenPendingChanges,
      onOpenErd,
      onOpenMetrics,
      onOpenPlatformOverview,
      onOpenDashboard,
      onOpenNewQuery,
      onNewRoutine,
      onNewView,
      onNewBucket,
      onImport,
      onToggleSidebar,
      onOpenSettings,
      appearanceCommands,
    ]
  );

  const filteredTables = useMemo(
    () => (currentDatabase?.tables || []).filter((table) => matches(table.name)),
    [currentDatabase, normalizedQuery]
  );

  const filteredRoutines = useMemo(
    () =>
      onSelectRoutine
        ? (currentDatabase?.routines || []).filter((routine) => matches(routine.name))
        : [],
    [currentDatabase, normalizedQuery, onSelectRoutine]
  );

  const filteredQueries = useMemo(
    () =>
      savedQueries.filter(
        (saved) => matches(saved.title) || matches(saved.sql)
      ),
    [savedQueries, normalizedQuery]
  );

  const items: PaletteItem[] = useMemo(
    () => [
      ...quickActions.map((action) => ({ id: action.id, run: action.run })),
      ...filteredTables.map((table) => ({
        id: `table-${table.id}`,
        run: () => {
          onSelectTable(table);
          onClose();
        },
      })),
      ...filteredRoutines.map((routine) => ({
        id: `routine-${routine.id}`,
        run: () => {
          onSelectRoutine?.(routine);
          onClose();
        },
      })),
      ...filteredQueries.map((saved) => ({
        id: `query-${saved.id}`,
        run: () => {
          onSelectQuery(saved.sql, saved.title);
          onClose();
        },
      })),
    ],
    [
      quickActions,
      filteredTables,
      filteredRoutines,
      filteredQueries,
      onSelectTable,
      onSelectRoutine,
      onSelectQuery,
      onClose,
    ]
  );

  itemsRef.current = items;
  selectedIndexRef.current = selectedIndex;

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setSelectedIndex(0);
    const focusTimer = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(focusTimer);
  }, [isOpen]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [normalizedQuery]);

  useEffect(() => {
    if (selectedIndex >= items.length) {
      setSelectedIndex(items.length === 0 ? 0 : items.length - 1);
    }
  }, [items.length, selectedIndex]);

  useEffect(() => {
    selectedRef.current?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex, query]);

  // Stop handling keys once closing, or a second Enter would re-run the item.
  const isPresent = useIsPresent();

  useEffect(() => {
    if (!isOpen || !isPresent) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) return;

      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }

      const count = itemsRef.current.length;
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        if (count === 0) return;
        setSelectedIndex((index) => (index + 1) % count);
        return;
      }

      if (event.key === 'ArrowUp') {
        event.preventDefault();
        if (count === 0) return;
        setSelectedIndex((index) => (index - 1 + count) % count);
        return;
      }

      if (event.key === 'Enter') {
        event.preventDefault();
        itemsRef.current[selectedIndexRef.current]?.run();
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, isPresent, onClose]);

  if (!isOpen) return null;

  const itemClass = (index: number) =>
    `w-full flex items-center justify-between px-3 py-2 rounded-xl text-foreground transition-colors ${
      index === selectedIndex
        ? 'bg-accent text-foreground'
        : 'hover:bg-accent hover:text-foreground'
    }`;

  let itemIndex = -1;
  const nextIndex = () => {
    itemIndex += 1;
    return itemIndex;
  };

  return (
    <Modal align="top" onScrimClick={onClose} role="presentation">
      <ModalPanel
        className="w-full max-w-2xl bg-popover border border-border rounded-2xl shadow-2xl overflow-hidden flex flex-col text-popover-foreground"
        role="dialog"
        aria-modal="true"
        aria-label={t('palette.dialog')}
      >
        <div className="flex items-center px-4 py-3 border-b border-border bg-background/60">
          <Search className="w-5 h-5 text-primary mr-3" />
          <input
            ref={inputRef}
            type="text"
            autoFocus
            placeholder={t('palette.placeholder', { shortcut: MOD_K })}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full bg-transparent text-foreground placeholder-muted-foreground text-sm focus:outline-none font-label"
            aria-autocomplete="list"
            aria-controls="command-palette-results"
          />
          <kbd className="hidden sm:inline px-1.5 py-0.5 mr-2 text-[0.625rem] font-mono bg-muted border border-border rounded text-muted-foreground">
            Esc{/* i18n-ignore: key name */}
          </kbd>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-accent text-muted-foreground hover:text-foreground"
            aria-label={t('palette.close')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div
          id="command-palette-results"
          className="max-h-[380px] overflow-y-auto p-2 space-y-4 font-sans text-xs"
          role="listbox"
        >
          {quickActions.length > 0 && (
            <div>
              <div className="px-3 py-1 text-[0.625rem] font-bold uppercase tracking-wider text-muted-foreground font-label">
                {t('palette.sections.quick')}
              </div>
              <div className="space-y-1 mt-1">
                {quickActions.map((action) => {
                  const index = nextIndex();
                  const Icon = action.icon;
                  return (
                    <button
                      key={action.id}
                      type="button"
                      role="option"
                      aria-selected={index === selectedIndex}
                      ref={index === selectedIndex ? selectedRef : undefined}
                      onMouseEnter={() => setSelectedIndex(index)}
                      onClick={action.run}
                      className={itemClass(index)}
                    >
                      <div className="flex items-center gap-2.5">
                        <Icon className={`w-4 h-4 ${action.iconClass}`} />
                        <span>{action.label}</span>
                      </div>
                      {'shortcut' in action && action.shortcut ? (
                        <span className="text-[0.625rem] font-mono text-muted-foreground">
                          {action.shortcut}
                        </span>
                      ) : (
                        <ArrowRight className="w-3.5 h-3.5 text-muted-foreground" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {filteredTables.length > 0 && (
            <div>
              <div className="px-3 py-1 text-[0.625rem] font-bold uppercase tracking-wider text-muted-foreground font-label">
                {t('palette.sections.tables', { count: String(filteredTables.length) })}
              </div>
              <div className="space-y-1 mt-1">
                {filteredTables.map((table) => {
                  const index = nextIndex();
                  return (
                    <button
                      key={table.id}
                      type="button"
                      role="option"
                      aria-selected={index === selectedIndex}
                      ref={index === selectedIndex ? selectedRef : undefined}
                      onMouseEnter={() => setSelectedIndex(index)}
                      onClick={() => {
                        onSelectTable(table);
                        onClose();
                      }}
                      className={itemClass(index)}
                    >
                      <div className="flex items-center gap-2.5 font-mono">
                        <Table className="w-4 h-4 text-primary" />
                        <span>{table.name}</span>
                      </div>
                      <div className="flex items-center gap-2 text-[0.625rem] text-muted-foreground font-mono">
                        {knownRowCount(table.rowCount) !== null && (
                          <span>{t('palette.rows', { count: table.rowCount, amount: systemFormat.number(table.rowCount) })}</span>
                        )}
                        <span className="px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                          {table.schema}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {filteredRoutines.length > 0 && (
            <div>
              <div className="px-3 py-1 text-[0.625rem] font-bold uppercase tracking-wider text-muted-foreground font-label">
                {t('palette.sections.functions', { count: String(filteredRoutines.length) })}
              </div>
              <div className="space-y-1 mt-1">
                {filteredRoutines.map((routine) => {
                  const index = nextIndex();
                  const Icon = routine.kind === 'procedure' ? Workflow : SquareFunction;
                  return (
                    <button
                      key={routine.id}
                      type="button"
                      role="option"
                      aria-selected={index === selectedIndex}
                      ref={index === selectedIndex ? selectedRef : undefined}
                      onMouseEnter={() => setSelectedIndex(index)}
                      onClick={() => {
                        onSelectRoutine?.(routine);
                        onClose();
                      }}
                      className={itemClass(index)}
                    >
                      <div className="flex items-center gap-2.5 font-mono min-w-0">
                        <Icon className="w-4 h-4 text-sky-400 shrink-0" />
                        <span className="truncate">
                          {routine.name}({routine.identityArguments})
                        </span>
                      </div>
                      <span className="px-1.5 py-0.5 rounded bg-muted text-muted-foreground text-[0.625rem] font-mono shrink-0">
                        {routine.schema}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {filteredQueries.length > 0 && (
            <div>
              <div className="px-3 py-1 text-[0.625rem] font-bold uppercase tracking-wider text-muted-foreground font-label">
                {t('palette.sections.queries', { count: String(filteredQueries.length) })}
              </div>
              <div className="space-y-1 mt-1">
                {filteredQueries.map((saved) => {
                  const index = nextIndex();
                  return (
                    <button
                      key={saved.id}
                      type="button"
                      role="option"
                      aria-selected={index === selectedIndex}
                      ref={index === selectedIndex ? selectedRef : undefined}
                      onMouseEnter={() => setSelectedIndex(index)}
                      onClick={() => {
                        onSelectQuery(saved.sql, saved.title);
                        onClose();
                      }}
                      className={`${itemClass(index)} text-left`}
                    >
                      <div className="min-w-0 pr-2">
                        <div className="font-medium text-foreground truncate">{saved.title}</div>
                        <div className="font-mono text-[0.625rem] text-muted-foreground truncate">
                          {saved.sql}
                        </div>
                      </div>
                      <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {items.length === 0 && (
            <div className="px-3 py-8 text-center text-muted-foreground">
              {t('palette.empty')}
            </div>
          )}
        </div>

        <div className="px-4 py-2 border-t border-border bg-background text-[0.625rem] text-muted-foreground flex items-center justify-between font-label">
          <span>{t('palette.hints', { shortcut: MOD_K })}</span>
          <span>{t('palette.activeDb', { name: currentDatabase?.name || t('palette.noDb') })}</span>
        </div>
      </ModalPanel>
    </Modal>
  );
};

export const CommandPalette: React.FC<CommandPaletteProps> = (props) => (
  <OverlayPresence isOpen={props.isOpen}>
    <CommandPaletteBody {...props} />
  </OverlayPresence>
);
