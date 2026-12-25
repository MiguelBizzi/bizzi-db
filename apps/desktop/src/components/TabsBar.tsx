import React, { useLayoutEffect, useRef, useState } from 'react';
import {
  Table as TableIcon,
  Code,
  Network,
  Activity,
  Logs,
  Edit3,
  Plus,
  X,
  Pin,
  Pencil,
  CopyX,
  ArrowLeftToLine,
  ArrowRightToLine,
  PanelRight,
  PanelLeft,
  PanelBottom,
  PanelTop,
  SquareFunction,
  Workflow,
  Eye,
  Layers,
  Clock,
  LayoutDashboard,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useI18n } from '../i18n';
import { useMotionPreference } from '../lib/motionPreference';
import { WorkspaceTab } from '../types';
import { ContextMenu, type ContextMenuItem } from './ui/ContextMenu';
import { EnvironmentBadge } from './ui/EnvironmentBadge';
import { canClosePaneTabs, type CloseTabKind } from '../lib/tabPaneActions';
import { tabNamesObject, type TabObjectKind } from '../lib/tabIcon';
import type { SplitDirection, SplitSide } from '../lib/workspaceLayout';

const INDICATOR_INSET_PX = 8;
const INDICATOR_HEIGHT_PX = 2;
const INDICATOR_TRANSITION = {
  type: 'spring' as const,
  duration: 0.2,
  bounce: 0.12,
};

interface TabsBarProps {
  tabs: WorkspaceTab[];
  activeTabId: string;
  focused?: boolean;
  onSelectTab: (tabId: string) => void;
  onCloseTab: (tabId: string) => void;
  onCloseTabs: (tabId: string, kind: CloseTabKind) => void;
  onRenameTab: (tabId: string, title: string) => void;
  onSplitPane: (tabId: string, direction: SplitDirection, side: SplitSide) => void;
  onOpenNewQueryTab: () => void;
  onReorderTabs?: (fromIndex: number, toIndex: number) => void;
  objectKindOf?: (tab: WorkspaceTab) => TabObjectKind | undefined;
  isProductionTab?: (tab: WorkspaceTab) => boolean;
}

type DragSession = {
  fromIndex: number;
  pointerId: number;
  startX: number;
  startY: number;
  active: boolean;
  insertAt: number;
};

const DRAG_THRESHOLD_PX = 5;
const ICON = 'w-3.5 h-3.5 text-muted-foreground shrink-0';

function insertIndexToDestination(fromIndex: number, insertAt: number): number {
  return fromIndex < insertAt ? insertAt - 1 : insertAt;
}

function isNoOpReorder(fromIndex: number, insertAt: number): boolean {
  return insertAt === fromIndex || insertAt === fromIndex + 1;
}

export const TabsBar: React.FC<TabsBarProps> = ({
  tabs,
  activeTabId,
  focused = true,
  onSelectTab,
  onCloseTab,
  onCloseTabs,
  onRenameTab,
  onSplitPane,
  onOpenNewQueryTab,
  onReorderTabs,
  objectKindOf,
  isProductionTab,
}) => {
  const { t } = useI18n();
  const listRef = useRef<HTMLDivElement>(null);
  const renameRef = useRef<HTMLInputElement>(null);
  const dragRef = useRef<DragSession | null>(null);
  const suppressClickRef = useRef(false);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [insertAt, setInsertAt] = useState<number | null>(null);
  const [indicator, setIndicator] = useState<{
    left: number;
    width: number;
    top: number;
  } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; tabId: string } | null>(null);
  const [renamingTabId, setRenamingTabId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const { reduced: reduceMotion } = useMotionPreference();

  const getTabIcon = (tab: WorkspaceTab) => {
    const cls = 'w-3.5 h-3.5';
    switch (objectKindOf?.(tab)) {
      case 'view':
        return <Eye className={`${cls} text-amber-400`} />;
      case 'function':
        return <SquareFunction className={`${cls} text-sky-400`} />;
      case 'procedure':
        return <Workflow className={`${cls} text-sky-400`} />;
      case 'table':
        return <TableIcon className={`${cls} text-primary`} />;
      case 'collection':
        return <Layers className={`${cls} text-primary`} />;
      case 'timeseries':
        return <Clock className={`${cls} text-sky-400`} />;
    }
    switch (tab.type) {
      case 'sql_editor':
      case 'document_query':
        return <Code className={`${cls} text-emerald-400`} />;
      case 'erd_schema':
        return <Network className={`${cls} text-purple-400`} />;
      case 'metrics':
        return <Activity className={`${cls} text-amber-400`} />;
      case 'platform_overview':
        return <LayoutDashboard className={`${cls} text-emerald-400`} />;
      case 'activity_log':
        return <Logs className={`${cls} text-secondary`} />;
      case 'schema_designer':
        return <Edit3 className={`${cls} text-rose-400`} />;
      default:
        return <TableIcon className={`${cls} text-muted-foreground`} />;
    }
  };

  const startRename = (tab: WorkspaceTab) => {
    setRenamingTabId(tab.id);
    setRenameValue(tab.title);
  };

  const commitRename = () => {
    if (!renamingTabId) return;
    onRenameTab(renamingTabId, renameValue);
    setRenamingTabId(null);
  };

  const cancelRename = () => {
    setRenamingTabId(null);
  };

  const updateInsertIndex = (clientX: number) => {
    const list = listRef.current;
    if (!list || !dragRef.current) return;

    const rect = list.getBoundingClientRect();
    const edge = 40;
    if (clientX > rect.right - edge) {
      list.scrollLeft += 14;
    } else if (clientX < rect.left + edge) {
      list.scrollLeft -= 14;
    }

    const nodes = list.querySelectorAll<HTMLElement>('[data-tab-index]');
    let nextInsert = nodes.length;
    for (let i = 0; i < nodes.length; i++) {
      const tabRect = nodes[i].getBoundingClientRect();
      if (clientX < tabRect.left + tabRect.width / 2) {
        nextInsert = i;
        break;
      }
    }

    dragRef.current.insertAt = nextInsert;
    setInsertAt(nextInsert);
  };

  const clearDrag = () => {
    dragRef.current = null;
    setDraggedIndex(null);
    setInsertAt(null);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>, index: number) => {
    if (e.button !== 0) return;
    if (renamingTabId) return;
    if ((e.target as HTMLElement).closest('button, input')) return;

    dragRef.current = {
      fromIndex: index,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      active: false,
      insertAt: index,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const session = dragRef.current;
    if (!session || session.pointerId !== e.pointerId) return;

    if (!session.active) {
      const dx = e.clientX - session.startX;
      const dy = e.clientY - session.startY;
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
      session.active = true;
      setDraggedIndex(session.fromIndex);
    }

    e.preventDefault();
    updateInsertIndex(e.clientX);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const session = dragRef.current;
    if (!session || session.pointerId !== e.pointerId) {
      clearDrag();
      return;
    }

    if (session.active) {
      const destination = insertIndexToDestination(session.fromIndex, session.insertAt);
      if (onReorderTabs && destination !== session.fromIndex) {
        onReorderTabs(session.fromIndex, destination);
      }
      const draggedTab = tabs[session.fromIndex];
      if (draggedTab) onSelectTab(draggedTab.id);
      suppressClickRef.current = true;
      e.preventDefault();
    }
    clearDrag();
  };

  const showInsertAt = (index: number) =>
    draggedIndex !== null &&
    insertAt === index &&
    !isNoOpReorder(draggedIndex, insertAt);

  const menuItems = (tabId: string): ContextMenuItem[] => {
    const tabIds = tabs.map((tab) => tab.id);
    return [
      {
        id: 'rename',
        label: t('shell.tabs.rename'),
        icon: <Pencil className={ICON} />,
        onSelect: () => {
          const tab = tabs.find((item) => item.id === tabId);
          if (tab) startRename(tab);
        },
      },
      {
        id: 'close-this',
        label: t('shell.tabs.closeThis'),
        icon: <X className={ICON} />,
        disabled: !canClosePaneTabs(tabIds, tabId, tabs, 'this'),
        onSelect: () => onCloseTab(tabId),
      },
      {
        id: 'close-others',
        label: t('shell.tabs.closeOthers'),
        icon: <CopyX className={ICON} />,
        disabled: !canClosePaneTabs(tabIds, tabId, tabs, 'others'),
        onSelect: () => onCloseTabs(tabId, 'others'),
      },
      {
        id: 'close-left',
        label: t('shell.tabs.closeLeft'),
        icon: <ArrowLeftToLine className={ICON} />,
        disabled: !canClosePaneTabs(tabIds, tabId, tabs, 'left'),
        onSelect: () => onCloseTabs(tabId, 'left'),
      },
      {
        id: 'close-right',
        label: t('shell.tabs.closeRight'),
        icon: <ArrowRightToLine className={ICON} />,
        disabled: !canClosePaneTabs(tabIds, tabId, tabs, 'right'),
        onSelect: () => onCloseTabs(tabId, 'right'),
      },
      { id: 'sep-split', label: '', separator: true },
      {
        id: 'split-right',
        label: t('shell.tabs.splitRight'),
        icon: <PanelRight className={ICON} />,
        onSelect: () => onSplitPane(tabId, 'row', 'after'),
      },
      {
        id: 'split-left',
        label: t('shell.tabs.splitLeft'),
        icon: <PanelLeft className={ICON} />,
        onSelect: () => onSplitPane(tabId, 'row', 'before'),
      },
      {
        id: 'split-down',
        label: t('shell.tabs.splitDown'),
        icon: <PanelBottom className={ICON} />,
        onSelect: () => onSplitPane(tabId, 'column', 'after'),
      },
      {
        id: 'split-up',
        label: t('shell.tabs.splitUp'),
        icon: <PanelTop className={ICON} />,
        onSelect: () => onSplitPane(tabId, 'column', 'before'),
      },
    ];
  };

  useLayoutEffect(() => {
    if (!renamingTabId) return;
    renameRef.current?.focus();
    renameRef.current?.select();
  }, [renamingTabId]);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list || !activeTabId) {
      setIndicator(null);
      return;
    }

    const measure = () => {
      const tab = list.querySelector<HTMLElement>(
        `[data-tab-id="${CSS.escape(activeTabId)}"]`,
      );
      if (!tab) {
        setIndicator((prev) => (prev === null ? prev : null));
        return;
      }

      const next = {
        left: tab.offsetLeft,
        width: tab.offsetWidth,
        top: tab.offsetTop + tab.offsetHeight - INDICATOR_HEIGHT_PX,
      };
      setIndicator((prev) =>
        prev &&
        prev.left === next.left &&
        prev.width === next.width &&
        prev.top === next.top
          ? prev
          : next,
      );
    };

    measure();
    const tab = list.querySelector<HTMLElement>(
      `[data-tab-id="${CSS.escape(activeTabId)}"]`,
    );
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    if (tab) observer.observe(tab);
    return () => observer.disconnect();
  }, [activeTabId, tabs, draggedIndex, insertAt, renamingTabId, renameValue]);

  return (
    <div
      className={`h-10 border-b border-border flex items-center px-2 select-none overflow-hidden shrink-0 text-foreground ${
        focused ? 'bg-background' : 'bg-muted/30'
      }`}
    >
      <div
        ref={listRef}
        className="relative flex-1 min-w-0 h-full flex items-center gap-1 flex-nowrap overflow-x-auto overflow-y-hidden scrollbar-none"
      >
        {tabs.map((tab, index) => {
          const isActive = tab.id === activeTabId;
          const isDragging = draggedIndex === index;
          const isRenaming = renamingTabId === tab.id;

          return (
            <React.Fragment key={tab.id}>
              {showInsertAt(index) && (
                <div className="w-0.5 h-6 rounded-full bg-primary shrink-0" aria-hidden />
              )}
              <div
                data-tab-id={tab.id}
                data-tab-index={index}
                onPointerDown={(e) => handlePointerDown(e, index)}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={clearDrag}
                onDoubleClick={() => startRename(tab)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onSelectTab(tab.id);
                  setMenu({ x: e.clientX, y: e.clientY, tabId: tab.id });
                }}
                onClick={() => {
                  if (suppressClickRef.current) {
                    suppressClickRef.current = false;
                    return;
                  }
                  if (isRenaming) return;
                  onSelectTab(tab.id);
                }}
                className={`group flex items-center gap-1.5 h-7 px-3 rounded-lg text-xs font-medium transition-colors shrink-0 max-w-[200px] touch-none ${
                  isRenaming ? 'cursor-text' : 'cursor-grab active:cursor-grabbing'
                } ${
                  isDragging
                    ? 'opacity-40'
                    : isActive
                    ? 'text-foreground'
                    : 'hover:bg-accent text-muted-foreground hover:text-foreground'
                }`}
              >
                <div className="shrink-0">{getTabIcon(tab)}</div>

                {isRenaming ? (
                  <input
                    ref={renameRef}
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    onBlur={commitRename}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitRename();
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        cancelRename();
                      }
                    }}
                    onClick={(e) => e.stopPropagation()}
                    className={`w-28 min-w-0 bg-transparent border-b border-primary outline-none ${tabNamesObject(tab) ? 'font-mono' : 'font-label'} text-xs text-foreground`}
                  />
                ) : (
                  <span className={`truncate ${tabNamesObject(tab) ? 'font-mono' : 'font-label'}`}>{tab.title}</span>
                )}

                {isProductionTab?.(tab) && <EnvironmentBadge environment="production" compact />}

                {tab.hasUncommittedChanges && (
                  <span
                    title={t('shell.tabs.uncommitted')}
                    className="w-2 h-2 rounded-full bg-amber-400 shrink-0 animate-pulse"
                  />
                )}

                {tab.isQueryRunning && (
                  <span className="w-2.5 h-2.5 border-2 border-primary border-t-transparent rounded-full animate-spin shrink-0" />
                )}

                {tab.isPinned && (
                  <Pin className="w-3 h-3 text-primary shrink-0 fill-primary/20" />
                )}

                {!tab.isPinned && !isRenaming && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onCloseTab(tab.id);
                    }}
                    className="p-0.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground opacity-0 group-hover:opacity-100 transition-opacity"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </React.Fragment>
          );
        })}
        {draggedIndex !== null &&
          insertAt === tabs.length &&
          !isNoOpReorder(draggedIndex, insertAt) && (
            <div className="w-0.5 h-6 rounded-full bg-primary shrink-0" aria-hidden />
          )}
        {indicator && !renamingTabId && (
          <motion.div
            aria-hidden
            className="pointer-events-none absolute top-0 left-0 z-10 rounded-full bg-primary"
            style={{ height: INDICATOR_HEIGHT_PX }}
            initial={false}
            animate={{
              x: indicator.left + INDICATOR_INSET_PX,
              y: indicator.top,
              width: Math.max(indicator.width - INDICATOR_INSET_PX * 2, 12),
            }}
            transition={reduceMotion ? { duration: 0 } : INDICATOR_TRANSITION}
          />
        )}
      </div>

      <button
        type="button"
        onClick={onOpenNewQueryTab}
        title={t('shell.newQuery')}
        className="ml-1 p-1.5 rounded-lg bg-muted hover:bg-accent border border-border text-muted-foreground hover:text-foreground transition-colors flex items-center justify-center shrink-0"
      >
        <Plus className="w-3.5 h-3.5" />
      </button>

      <AnimatePresence>
      {menu && (
        <ContextMenu
          key={`${menu.x}:${menu.y}`}
          x={menu.x}
          y={menu.y}
          items={menuItems(menu.tabId)}
          onClose={() => setMenu(null)}
        />
      )}
      </AnimatePresence>
    </div>
  );
};
