import type { Paradigm } from '@db/shared';
import type { WorkspaceTab } from '../../types';
import { EMPTY_CONTEXT, type CommandContext } from './context';

export interface AppContextInput {
  tabs: WorkspaceTab[];
  activeTabId: string;
  currentDbId: string | null;
  pendingCount: number;
  /** Number of tabs in the focused pane (0 when there is none). */
  paneTabCount: number;
  /** Size of the closed-tab stack. */
  closedTabCount: number;
  /** Named open flags of modals and drawers; any `true` makes `modalOpen` true. */
  modals: Record<string, boolean>;
  workspaceCovered?: boolean;
  /** When false, New Function is disabled. Omitted means the engine has routines. */
  routines?: boolean;
  paradigm?: Paradigm;
  platformOverview?: boolean;
  structureLocked?: boolean;
  tableReadOnly?: boolean;
  policyTarget?: boolean;
  dashboardLink?: boolean;
}

/** The app-level part of the command context (pure). Local scopes and focus are merged later. */
export function deriveCommandContext(input: AppContextInput): CommandContext {
  const activeTab = input.tabs.find((t) => t.id === input.activeTabId);
  return {
    ...EMPTY_CONTEXT,
    activeTabType: activeTab?.type ?? null,
    tabCount: input.tabs.length,
    paneTabCount: input.paneTabCount,
    closedTabCount: input.closedTabCount,
    pendingCount: input.pendingCount,
    connectionOpen: Boolean(input.currentDbId),
    paradigm: input.paradigm ?? null,
    structureLocked: Boolean(input.structureLocked),
    tableReadOnly: Boolean(input.tableReadOnly),
    policyTarget: Boolean(input.policyTarget),
    dashboardLink: Boolean(input.dashboardLink),
    modalOpen: Object.values(input.modals).some(Boolean),
    workspaceCovered: Boolean(input.workspaceCovered),
    capabilities: {
      routines: input.routines !== false,
      platformOverview: Boolean(input.platformOverview),
    },
  };
}
