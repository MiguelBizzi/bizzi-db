import type { MessageKey } from '@db/i18n';
import type { DesktopMessages } from '../../locales';
import type { T } from '../../i18n';
import type { Platform } from './accelerator';
import type { CommandContext } from './context';

export interface Command {
  id: string;
  dynamicLabel?(ctx: CommandContext, t: T): string;
  accelerator?: string;
  /** Replaces `accelerator` on Windows and Linux; macOS always uses `accelerator`. */
  nonMacAccelerator?: string;
  /** Replaces `nonMacAccelerator` and `accelerator` on Linux only. */
  linuxAccelerator?: string;
  enabled(ctx: CommandContext): boolean;
  allowInModal?: boolean;
  typingConflict?: boolean;
}

const connectionOpen = (ctx: CommandContext): boolean => ctx.connectionOpen;
const sqlEditorActive = (ctx: CommandContext): boolean => ctx.activeTabType === 'sql_editor';
const paneHasTabs =
  (min: number) =>
  (ctx: CommandContext): boolean =>
    ctx.paneTabCount >= min;
const tabActive = (ctx: CommandContext): boolean => ctx.activeTabType !== null;
const tableDataActive = (ctx: CommandContext): boolean => ctx.activeTabType === 'table_data';
const collectionActive = (ctx: CommandContext): boolean => ctx.activeTabType === 'collection_documents';
const overviewActive = (ctx: CommandContext): boolean => ctx.activeTabType === 'platform_overview';
const queryEditorActive = (ctx: CommandContext): boolean =>
  ctx.activeTabType === 'sql_editor' || ctx.activeTabType === 'document_query';
const isDocument = (ctx: CommandContext): boolean => ctx.paradigm === 'document';
// Relational-only features name the paradigm they need, so a third paradigm starts without them.
const isRelational = (ctx: CommandContext): boolean => ctx.paradigm === 'relational';
const relationalOpen = (ctx: CommandContext): boolean => ctx.connectionOpen && isRelational(ctx);
const writableCollectionActive = (ctx: CommandContext): boolean =>
  collectionActive(ctx) && !ctx.collectionReadOnly;
const hasPendingChanges = (ctx: CommandContext): boolean => ctx.pendingCount > 0;

/** `view.tab.1`…`view.tab.8` select that tab; `view.tab.9` selects the last (browser convention). */
const goToTabCommands: Command[] = Array.from({ length: 9 }, (_, i) => {
  const n = i + 1;
  return {
    id: `view.tab.${n}`,
    accelerator: `CmdOrCtrl+${n}`,
    enabled: paneHasTabs(n === 9 ? 1 : n),
  };
});

export const COMMANDS: readonly Command[] = [
  { id: 'app.settings', accelerator: 'CmdOrCtrl+,', enabled: () => true, allowInModal: true },
  { id: 'app.themes', accelerator: 'CmdOrCtrl+Shift+,', enabled: () => true, allowInModal: true },
  { id: 'app.checkUpdates', enabled: () => true },
  // Linux only: macOS has the native Quit and Windows has Alt+F4, so neither carries an accelerator.
  { id: 'app.quit', linuxAccelerator: 'CmdOrCtrl+Q', enabled: () => true, allowInModal: true },
  { id: 'file.newQuery', accelerator: 'CmdOrCtrl+T', enabled: connectionOpen },
  { id: 'file.newConnection', accelerator: 'CmdOrCtrl+N', enabled: () => true },
  {
    id: 'file.newTable',
    dynamicLabel: (ctx, t) => t(isDocument(ctx) ? 'commands.variants.file.newTable' : 'commands.file.newTable'),
    accelerator: 'CmdOrCtrl+Shift+N',
    enabled: connectionOpen,
  },
  { id: 'file.newView', accelerator: 'CmdOrCtrl+Alt+V', enabled: relationalOpen },
  {
    id: 'file.newFunction',
    accelerator: 'CmdOrCtrl+Alt+F',
    enabled: (ctx) => relationalOpen(ctx) && ctx.capabilities.routines,
  },
  {
    id: 'file.newIndex',
    accelerator: 'CmdOrCtrl+Shift+I',
    enabled: (ctx) =>
      ctx.connectionOpen &&
      !ctx.structureLocked &&
      (ctx.activeTabType === 'table_data' ||
        ctx.activeTabType === 'schema_designer' ||
        (collectionActive(ctx) && !ctx.collectionIndexesReadOnly)),
  },
  {
    id: 'file.newPolicy',
    accelerator: 'CmdOrCtrl+Alt+R',
    enabled: (ctx) => ctx.connectionOpen && ctx.policyTarget,
  },
  {
    id: 'file.newBucket',
    accelerator: 'CmdOrCtrl+Alt+B',
    enabled: (ctx) => ctx.connectionOpen && ctx.capabilities.platformOverview,
  },
  { id: 'file.newTheme', accelerator: 'CmdOrCtrl+Alt+N', enabled: () => true, allowInModal: true },
  { id: 'file.saveQuery', accelerator: 'CmdOrCtrl+S', enabled: queryEditorActive },
  {
    id: 'file.import',
    accelerator: 'CmdOrCtrl+O',
    enabled: (ctx) => (tableDataActive(ctx) && !ctx.tableReadOnly) || writableCollectionActive(ctx),
  },
  {
    id: 'file.export',
    accelerator: 'CmdOrCtrl+E',
    enabled: (ctx) =>
      tableDataActive(ctx) || collectionActive(ctx) || (sqlEditorActive(ctx) && ctx.sqlResultPresent),
  },
  { id: 'file.closeTab', accelerator: 'CmdOrCtrl+W', enabled: paneHasTabs(1) },
  { id: 'file.closeOthers', accelerator: 'CmdOrCtrl+Alt+W', enabled: paneHasTabs(2) },
  { id: 'file.closeRight', enabled: paneHasTabs(2) },
  {
    id: 'file.reopenTab',
    accelerator: 'CmdOrCtrl+Shift+T',
    enabled: (ctx) => ctx.closedTabCount > 0,
  },
  {
    id: 'file.closeWindow',
    accelerator: 'CmdOrCtrl+Shift+W',
    enabled: () => true,
    allowInModal: true,
  },
  // Grid commands share their keys with text editing (⌘F, ⌘I, ⌘⌫), so they yield to a focused input.
  {
    id: 'edit.find',
    dynamicLabel: (ctx, t) => t(collectionActive(ctx) ? 'commands.variants.edit.find' : 'commands.edit.find'),
    accelerator: 'CmdOrCtrl+F',
    enabled: (ctx) => tableDataActive(ctx) || collectionActive(ctx),
    typingConflict: true,
  },
  {
    id: 'edit.insertRow',
    dynamicLabel: (ctx, t) => t(collectionActive(ctx) ? 'commands.variants.edit.insertRow' : 'commands.edit.insertRow'),
    accelerator: 'CmdOrCtrl+I',
    enabled: (ctx) => tableDataActive(ctx) || writableCollectionActive(ctx),
    typingConflict: true,
  },
  {
    id: 'edit.insertDocumentJson',
    accelerator: 'CmdOrCtrl+Alt+J',
    enabled: writableCollectionActive,
  },
  {
    id: 'edit.editDocument',
    accelerator: 'CmdOrCtrl+Alt+E',
    enabled: (ctx) => writableCollectionActive(ctx) && ctx.selectedRowCount === 1,
  },
  {
    id: 'edit.copyDocument',
    accelerator: 'CmdOrCtrl+Alt+C',
    enabled: (ctx) => collectionActive(ctx) && ctx.selectedRowCount === 1,
  },
  {
    id: 'edit.copyQuery',
    accelerator: 'CmdOrCtrl+Alt+Y',
    enabled: collectionActive,
  },
  {
    id: 'edit.deleteRows',
    dynamicLabel: (ctx, t) => t(collectionActive(ctx) ? 'commands.variants.edit.deleteRows' : 'commands.edit.deleteRows'),
    accelerator: 'CmdOrCtrl+Backspace',
    nonMacAccelerator: 'Delete',
    enabled: (ctx) => (tableDataActive(ctx) || writableCollectionActive(ctx)) && ctx.selectedRowCount > 0,
    typingConflict: true,
  },
  // Its target is a focused foreign key field (Insert Row drawer) or the grid's active cell,
  // so it must also run inside the drawer and while that field takes text.
  {
    id: 'edit.chooseReferencedRow',
    accelerator: 'CmdOrCtrl+J',
    enabled: (ctx) => ctx.foreignKeyTarget,
    allowInModal: true,
  },
  { id: 'edit.openJson', accelerator: 'CmdOrCtrl+Shift+J', enabled: (ctx) => ctx.jsonCell },
  { id: 'edit.formatSql', accelerator: 'CmdOrCtrl+Shift+F', enabled: sqlEditorActive },
  { id: 'edit.toggleComment', accelerator: 'CmdOrCtrl+/', enabled: queryEditorActive },
  {
    id: 'query.run',
    dynamicLabel: (ctx, t) => t(ctx.sqlSelectionPresent ? 'commands.variants.query.run' : 'commands.query.run'),
    accelerator: 'CmdOrCtrl+Enter',
    enabled: queryEditorActive,
  },
  { id: 'query.runAll', accelerator: 'CmdOrCtrl+Shift+Enter', enabled: queryEditorActive },
  {
    id: 'query.commit',
    accelerator: 'CmdOrCtrl+Shift+S',
    enabled: hasPendingChanges,
  },
  { id: 'query.discard', enabled: hasPendingChanges },
  { id: 'query.review', accelerator: 'CmdOrCtrl+Shift+P', enabled: connectionOpen },
  // Switch and Back stay enabled without a connection; their handlers are no-ops there.
  { id: 'conn.switch', enabled: () => true },
  { id: 'conn.back', enabled: () => true },
  { id: 'conn.edit', enabled: connectionOpen },
  { id: 'conn.reconnect', enabled: connectionOpen },
  { id: 'conn.disconnect', enabled: connectionOpen },
  {
    id: 'conn.refreshSchema',
    accelerator: 'CmdOrCtrl+Shift+R',
    nonMacAccelerator: 'CmdOrCtrl+F5',
    linuxAccelerator: 'CmdOrCtrl+Shift+R',
    enabled: connectionOpen,
  },
  {
    id: 'conn.refreshTable',
    dynamicLabel: (ctx, t) =>
      t(
        collectionActive(ctx)
          ? 'commands.variants.conn.refreshTable'
          : overviewActive(ctx)
            ? 'commands.variants.conn.refreshOverview'
            : 'commands.conn.refreshTable',
      ),
    accelerator: 'CmdOrCtrl+R',
    nonMacAccelerator: 'F5',
    enabled: (ctx) => tableDataActive(ctx) || collectionActive(ctx) || overviewActive(ctx),
  },
  {
    id: 'view.palette',
    accelerator: 'CmdOrCtrl+K',
    // Always available: the palette also works on the connection picker (no connection).
    enabled: () => true,
    allowInModal: true,
  },
  { id: 'view.toggleSidebar', accelerator: 'CmdOrCtrl+B', enabled: connectionOpen },
  { id: 'view.erd', accelerator: 'CmdOrCtrl+Shift+E', enabled: relationalOpen },
  {
    id: 'view.platform',
    accelerator: 'CmdOrCtrl+Alt+P',
    enabled: (ctx) => ctx.connectionOpen && ctx.capabilities.platformOverview,
  },
  {
    id: 'view.dashboard',
    accelerator: 'CmdOrCtrl+Alt+O',
    enabled: (ctx) => ctx.connectionOpen && ctx.dashboardLink,
  },
  { id: 'view.metrics', accelerator: 'CmdOrCtrl+Shift+M', enabled: relationalOpen },
  { id: 'view.activity', accelerator: 'CmdOrCtrl+Shift+L', enabled: connectionOpen },
  { id: 'view.nextTab', accelerator: 'CmdOrCtrl+Shift+]', nonMacAccelerator: 'CmdOrCtrl+Tab', enabled: paneHasTabs(2) },
  { id: 'view.prevTab', accelerator: 'CmdOrCtrl+Shift+[', nonMacAccelerator: 'CmdOrCtrl+Shift+Tab', enabled: paneHasTabs(2) },
  ...goToTabCommands,
  { id: 'view.splitRight', accelerator: 'CmdOrCtrl+Alt+\\', enabled: tabActive },
  { id: 'view.splitDown', enabled: tabActive },
  {
    id: 'view.toggleFieldExpansion',
    accelerator: 'CmdOrCtrl+Alt+X',
    enabled: (ctx) => collectionActive(ctx) && ctx.fieldExpandable,
  },
  { id: 'view.toggleTheme', accelerator: 'CmdOrCtrl+Shift+D', enabled: () => true, allowInModal: true },
  // `textSizeAccelerator` in keyboard.ts maps the other keys that type + and - to these.
  { id: 'view.textLarger', accelerator: 'CmdOrCtrl+=', enabled: () => true, allowInModal: true },
  { id: 'view.textSmaller', accelerator: 'CmdOrCtrl+-', enabled: () => true, allowInModal: true },
  { id: 'view.textReset', accelerator: 'CmdOrCtrl+0', enabled: () => true, allowInModal: true },
  { id: 'view.resetAppearance', accelerator: 'CmdOrCtrl+Alt+0', enabled: () => true, allowInModal: true },
  { id: 'view.toggleFullscreen', nonMacAccelerator: 'F11', enabled: () => true },
  { id: 'help.docs', enabled: () => true },
  { id: 'help.whatsNew', enabled: () => true },
  { id: 'help.releaseNotes', enabled: () => true },
  { id: 'help.reportIssue', enabled: () => true },
  { id: 'help.shortcuts', enabled: () => true },
];

export function commandById(id: string): Command {
  const cmd = COMMANDS.find((c) => c.id === id);
  if (!cmd) throw new Error(`Unknown command "${id}"`);
  return cmd;
}

/** The accelerator `cmd` carries on `platform`, if any. */
export function acceleratorFor(cmd: Command, platform: Platform): string | undefined {
  if (platform === 'macos') return cmd.accelerator;
  if (platform === 'linux') return cmd.linuxAccelerator ?? cmd.nonMacAccelerator ?? cmd.accelerator;
  return cmd.nonMacAccelerator ?? cmd.accelerator;
}

export function isCommandEnabled(cmd: Command, ctx: CommandContext): boolean {
  if (ctx.modalOpen && !cmd.allowInModal) return false;
  if (cmd.typingConflict && ctx.textInputFocused) return false;
  return cmd.enabled(ctx);
}

/** Whether to show a control for `id` at all. An open dialog disables a command but must not hide its button. */
export function isCommandAvailable(id: string, ctx: CommandContext): boolean {
  return commandById(id).enabled(ctx);
}

/** The label of command `id`: its context-dependent variant when `ctx` is given and the command has one. */
export function commandLabel(id: string, t: T, ctx?: CommandContext): string {
  return labelOf(commandById(id), t, ctx);
}

function labelOf(cmd: Command, t: T, ctx?: CommandContext): string {
  if (ctx && cmd.dynamicLabel) return cmd.dynamicLabel(ctx, t);
  // Ids with a numeric segment (`view.tab.1`) are string keys, which the key type cannot see.
  return t(`commands.${cmd.id}` as MessageKey<DesktopMessages>);
}

export function menuState(
  ctx: CommandContext,
  t: T,
  commands: readonly Command[] = COMMANDS,
): { enabled: Record<string, boolean>; labels: Record<string, string> } {
  const enabled: Record<string, boolean> = {};
  const labels: Record<string, string> = {};
  for (const cmd of commands) {
    enabled[cmd.id] = isCommandEnabled(cmd, ctx);
    labels[cmd.id] = labelOf(cmd, t, ctx);
  }
  return { enabled, labels };
}
