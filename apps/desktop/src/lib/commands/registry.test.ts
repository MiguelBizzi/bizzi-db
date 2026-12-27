import { describe, expect, test } from 'bun:test';
import type { Paradigm } from '@db/shared';
import { formatAccelerator, normalizeAccelerator, parseAccelerator, type Platform } from './accelerator';
import { tEn, translatorFor } from '../../i18n';
import { EMPTY_CONTEXT, type CommandContext } from './context';
import { reservedAccelerators } from './reserved';
import {
  COMMANDS,
  acceleratorFor,
  commandById,
  commandLabel,
  isCommandAvailable,
  isCommandEnabled,
  menuState as menuStateWith,
  type Command,
} from './registry';
import { currentPlatform, shortcutLabel } from './shortcutLabel';

const ctx = (over: Partial<CommandContext> = {}): CommandContext => ({ ...EMPTY_CONTEXT, ...over });

const withAccelerator = COMMANDS.filter((c) => c.accelerator !== undefined);
const PLATFORMS: Platform[] = ['macos', 'windows', 'linux'];

describe('COMMANDS registry invariants', () => {
  test('every id is unique', () => {
    const ids = COMMANDS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test('every accelerator parses', () => {
    for (const c of withAccelerator) {
      expect(() => parseAccelerator(c.accelerator as string)).not.toThrow();
    }
  });

  test('every non-mac override parses', () => {
    for (const c of COMMANDS.filter((c) => c.nonMacAccelerator !== undefined)) {
      expect(() => parseAccelerator(c.nonMacAccelerator as string)).not.toThrow();
    }
  });

  for (const platform of PLATFORMS) {
    const effective = COMMANDS.flatMap((c) => {
      const acc = acceleratorFor(c, platform);
      return acc === undefined ? [] : [acc];
    });

    test(`every accelerator is unique after normalization on ${platform}`, () => {
      const normalized = effective.map(normalizeAccelerator);
      expect(new Set(normalized).size).toBe(normalized.length);
    });

    test(`no accelerator is reserved on ${platform}`, () => {
      const reserved = new Set(reservedAccelerators(platform).map(normalizeAccelerator));
      for (const acc of effective) expect(reserved.has(normalizeAccelerator(acc))).toBe(false);
    });
  }

  test('windows shortcut map matches the spec', () => {
    const expected: Array<[string, string]> = [
      ['edit.deleteRows', 'Delete'],
      ['conn.refreshTable', 'F5'],
      ['conn.refreshSchema', 'Ctrl+F5'],
      ['view.nextTab', 'Ctrl+Tab'],
      ['view.prevTab', 'Ctrl+Shift+Tab'],
      ['view.toggleFullscreen', 'F11'],
      ['file.newView', 'Ctrl+Alt+V'],
      ['query.run', 'Ctrl+Enter'],
      ['view.tab.9', 'Ctrl+9'],
    ];
    for (const [id, shortcut] of expected) {
      const acc = acceleratorFor(commandById(id), 'windows');
      expect(formatAccelerator(acc as string, 'windows')).toBe(shortcut);
    }
  });

  test('linux shortcut map matches the spec', () => {
    const expected: Array<[string, string]> = [
      ['conn.refreshSchema', 'Ctrl+Shift+R'],
      ['app.quit', 'Ctrl+Q'],
      ['conn.refreshTable', 'F5'],
      ['edit.deleteRows', 'Delete'],
      ['view.nextTab', 'Ctrl+Tab'],
      ['view.toggleFullscreen', 'F11'],
      ['file.newView', 'Ctrl+Alt+V'],
    ];
    for (const [id, shortcut] of expected) {
      const acc = acceleratorFor(commandById(id), 'linux');
      expect(formatAccelerator(acc as string, 'linux')).toBe(shortcut);
    }
  });

  test('windows and macOS are unchanged by the linux overrides', () => {
    expect(acceleratorFor(commandById('conn.refreshSchema'), 'windows')).toBe('CmdOrCtrl+F5');
    expect(acceleratorFor(commandById('conn.refreshSchema'), 'macos')).toBe('CmdOrCtrl+Shift+R');
    expect(acceleratorFor(commandById('app.quit'), 'windows')).toBeUndefined();
    expect(acceleratorFor(commandById('app.quit'), 'macos')).toBeUndefined();
  });

  test('app.quit stays available with a modal open', () => {
    const cmd = commandById('app.quit');
    expect(commandLabel(cmd.id, tEn)).toBe('Quit');
    expect(isCommandEnabled(cmd, ctx({ modalOpen: true }))).toBe(true);
  });

  test('every linux override parses', () => {
    for (const c of COMMANDS.filter((c) => c.linuxAccelerator !== undefined)) {
      expect(() => parseAccelerator(c.linuxAccelerator as string)).not.toThrow();
    }
  });

  test('linux reserved list', () => {
    const reserved = reservedAccelerators('linux').map(normalizeAccelerator);
    for (const acc of ['CmdOrCtrl+F5', 'CmdOrCtrl+Alt+ArrowLeft', 'CmdOrCtrl+Alt+T', 'CmdOrCtrl+Shift+Z', 'Alt+F4']) {
      expect(reserved).toContain(normalizeAccelerator(acc));
    }
    expect(reserved).not.toContain(normalizeAccelerator('CmdOrCtrl+Q'));
  });

  test('macOS accelerators are unchanged', () => {
    expect(acceleratorFor(commandById('edit.deleteRows'), 'macos')).toBe('CmdOrCtrl+Backspace');
    expect(acceleratorFor(commandById('view.toggleFullscreen'), 'macos')).toBeUndefined();
  });

  test('windows reserved list', () => {
    const reserved = reservedAccelerators('windows').map(normalizeAccelerator);
    for (const acc of ['Alt+F4', 'CmdOrCtrl+Y', 'F10', 'F12', 'Alt+Space', 'CmdOrCtrl+Escape']) {
      expect(reserved).toContain(normalizeAccelerator(acc));
    }
  });

  test('full screen is always enabled and not allowed in a modal', () => {
    const cmd = commandById('view.toggleFullscreen');
    expect(commandLabel(cmd.id, tEn)).toBe('Full Screen');
    expect(cmd.allowInModal ?? false).toBe(false);
  });

  test('registers the Phase 1 to Phase 4 command ids', () => {
    expect(COMMANDS.map((c) => c.id).sort()).toEqual(
      [
        'app.settings',
        'app.themes',
        'app.checkUpdates',
        'app.quit',
        'file.newQuery',
        'file.newTheme',
        'view.toggleTheme',
        'view.textLarger',
        'view.textSmaller',
        'view.textReset',
        'view.resetAppearance',
        'file.saveQuery',
        'file.import',
        'file.export',
        'edit.formatSql',
        'edit.toggleComment',
        'edit.find',
        'edit.insertRow',
        'edit.insertDocumentJson',
        'edit.editDocument',
        'edit.copyDocument',
        'edit.copyQuery',
        'edit.deleteRows',
        'edit.chooseReferencedRow',
        'edit.openJson',
        'file.closeTab',
        'file.closeOthers',
        'file.closeRight',
        'file.reopenTab',
        'file.closeWindow',
        'query.run',
        'query.runAll',
        'query.review',
        'query.commit',
        'query.discard',
        'conn.refreshTable',
        'file.newConnection',
        'file.newTable',
        'file.newView',
        'file.newFunction',
        'file.newIndex',
        'file.newPolicy',
        'file.newBucket',
        'conn.switch',
        'conn.back',
        'conn.edit',
        'conn.reconnect',
        'conn.disconnect',
        'conn.refreshSchema',
        'view.palette',
        'view.toggleSidebar',
        'view.erd',
        'view.platform',
        'view.dashboard',
        'view.metrics',
        'view.activity',
        'view.nextTab',
        'view.prevTab',
        'view.tab.1',
        'view.tab.2',
        'view.tab.3',
        'view.tab.4',
        'view.tab.5',
        'view.tab.6',
        'view.tab.7',
        'view.tab.8',
        'view.tab.9',
        'view.splitRight',
        'view.splitDown',
        'view.toggleFieldExpansion',
        'view.toggleFullscreen',
        'help.docs',
        'help.whatsNew',
        'help.releaseNotes',
        'help.reportIssue',
        'help.shortcuts',
      ].sort(),
    );
  });

  test('tab and pane commands have the expected labels and accelerators', () => {
    const spec: Array<[string, string, string | undefined]> = [
      ['file.closeTab', 'Close Tab', 'CmdOrCtrl+W'],
      ['file.closeOthers', 'Close Other Tabs', 'CmdOrCtrl+Alt+W'],
      ['file.closeRight', 'Close Tabs to the Right', undefined],
      ['file.reopenTab', 'Reopen Closed Tab', 'CmdOrCtrl+Shift+T'],
      ['view.nextTab', 'Next Tab', 'CmdOrCtrl+Shift+]'],
      ['view.prevTab', 'Previous Tab', 'CmdOrCtrl+Shift+['],
      ['view.splitRight', 'Split Pane Right', 'CmdOrCtrl+Alt+\\'],
      ['view.splitDown', 'Split Pane Down', undefined],
      ['view.toggleSidebar', 'Toggle Sidebar', 'CmdOrCtrl+B'],
    ];
    for (let n = 1; n <= 8; n++) spec.push([`view.tab.${n}`, `Tab ${n}`, `CmdOrCtrl+${n}`]);
    spec.push(['view.tab.9', 'Last Tab', 'CmdOrCtrl+9']);
    for (const [id, label, accelerator] of spec) {
      const cmd = commandById(id);
      expect(commandLabel(cmd.id, tEn)).toBe(label);
      expect(cmd.accelerator).toBe(accelerator);
      expect(cmd.allowInModal ?? false).toBe(false);
    }
  });

  test('grid and pending-change commands have the expected labels, accelerators and typing rules', () => {
    const spec: Array<[string, string, string | undefined, boolean]> = [
      ['edit.find', 'Find in Table…', 'CmdOrCtrl+F', true],
      ['edit.insertRow', 'Insert Row', 'CmdOrCtrl+I', true],
      ['edit.deleteRows', 'Delete Selected Rows', 'CmdOrCtrl+Backspace', true],
      ['file.import', 'Import…', 'CmdOrCtrl+O', false],
      ['file.export', 'Export Results…', 'CmdOrCtrl+E', false],
      ['query.commit', 'Commit Pending Changes', 'CmdOrCtrl+Shift+S', false],
      ['query.discard', 'Discard Pending Changes', undefined, false],
    ];
    for (const [id, label, accelerator, typingConflict] of spec) {
      const cmd = commandById(id);
      expect(commandLabel(cmd.id, tEn)).toBe(label);
      expect(cmd.accelerator).toBe(accelerator);
      expect(cmd.typingConflict ?? false).toBe(typingConflict);
      expect(cmd.allowInModal ?? false).toBe(false);
    }
  });

  test('choose referenced row opens from a focused foreign key field', () => {
    const cmd = commandById('edit.chooseReferencedRow');
    expect(commandLabel(cmd.id, tEn)).toBe('Choose Referenced Row…');
    expect(cmd.accelerator).toBe('CmdOrCtrl+J');
    expect(cmd.typingConflict ?? false).toBe(false);
    expect(cmd.allowInModal).toBe(true);
  });

  test('open JSON opens the active cell', () => {
    const cmd = commandById('edit.openJson');
    expect(commandLabel(cmd.id, tEn)).toBe('Open JSON…');
    expect(cmd.accelerator).toBe('CmdOrCtrl+Shift+J');
    expect(cmd.allowInModal ?? false).toBe(false);
  });

  test('connection and schema commands have the expected labels, accelerators and rules', () => {
    const spec: Array<[string, string, string | undefined]> = [
      ['file.newConnection', 'New Connection…', 'CmdOrCtrl+N'],
      ['file.newTable', 'New Table…', 'CmdOrCtrl+Shift+N'],
      ['file.newView', 'New View…', 'CmdOrCtrl+Alt+V'],
      ['file.newFunction', 'New Function…', 'CmdOrCtrl+Alt+F'],
      ['file.newIndex', 'New Index…', 'CmdOrCtrl+Shift+I'],
      ['file.newPolicy', 'New Policy', 'CmdOrCtrl+Alt+R'],
      ['file.newBucket', 'New Storage Bucket…', 'CmdOrCtrl+Alt+B'],
      ['conn.switch', 'Switch Connection…', undefined],
      ['conn.back', 'Back to Connections', undefined],
      ['conn.edit', 'Edit Connection…', undefined],
      ['conn.reconnect', 'Reconnect', undefined],
      ['conn.disconnect', 'Disconnect', undefined],
      ['conn.refreshSchema', 'Refresh Schema', 'CmdOrCtrl+Shift+R'],
    ];
    for (const [id, label, accelerator] of spec) {
      const cmd = commandById(id);
      expect(commandLabel(cmd.id, tEn)).toBe(label);
      expect(cmd.accelerator).toBe(accelerator);
      expect(cmd.allowInModal ?? false).toBe(false);
      expect(cmd.typingConflict ?? false).toBe(false);
    }
  });

  test('appearance commands work everywhere, over a dialog and while typing', () => {
    const spec: Array<[string, string, string]> = [
      ['app.themes', 'Themes…', 'CmdOrCtrl+Shift+,'],
      ['file.newTheme', 'New Theme', 'CmdOrCtrl+Alt+N'],
      ['view.toggleTheme', 'Toggle Light/Dark', 'CmdOrCtrl+Shift+D'],
      ['view.textLarger', 'Increase Text Size', 'CmdOrCtrl+='],
      ['view.textSmaller', 'Decrease Text Size', 'CmdOrCtrl+-'],
      ['view.textReset', 'Reset Text Size', 'CmdOrCtrl+0'],
      ['view.resetAppearance', 'Reset Appearance to Default', 'CmdOrCtrl+Alt+0'],
    ];
    for (const [id, label, accelerator] of spec) {
      const cmd = commandById(id);
      expect(commandLabel(cmd.id, tEn)).toBe(label);
      for (const platform of ['macos', 'windows', 'linux'] as const) {
        expect(acceleratorFor(cmd, platform)).toBe(accelerator);
      }
      expect(isCommandEnabled(cmd, ctx())).toBe(true);
      expect(isCommandEnabled(cmd, ctx({ modalOpen: true, workspaceCovered: true, textInputFocused: true }))).toBe(true);
    }
  });

  test('help commands have the expected labels, no accelerator and are not allowed in a modal', () => {
    const spec: Array<[string, string]> = [
      ['help.docs', 'Documentation'],
      ['help.whatsNew', "What's New"],
      ['help.releaseNotes', 'Release Notes'],
      ['help.reportIssue', 'Report an Issue'],
      ['help.shortcuts', 'Keyboard Shortcuts…'],
    ];
    for (const [id, label] of spec) {
      const cmd = commandById(id);
      expect(commandLabel(cmd.id, tEn)).toBe(label);
      expect(cmd.accelerator).toBeUndefined();
      expect(cmd.allowInModal ?? false).toBe(false);
      expect(cmd.typingConflict ?? false).toBe(false);
    }
  });

  test('CmdOrCtrl+Backspace parses as Cmd/Ctrl + Backspace', () => {
    const parsed = parseAccelerator('CmdOrCtrl+Backspace');
    expect(parsed.cmd).toBe(true);
    expect(parsed.key).toBe('BACKSPACE');
  });
});

describe('commandById', () => {
  test('returns the command', () => {
    expect(commandLabel('file.newQuery', tEn)).toBe('New Query Tab');
  });

  test('throws for an unknown id', () => {
    expect(() => commandById('nope.nothing')).toThrow();
  });
});

describe('isCommandEnabled', () => {
  const rows: Array<[string, Partial<CommandContext>, boolean]> = [
    ['conn.refreshTable', { activeTabType: 'table_data' }, true],
    ['conn.refreshTable', { activeTabType: 'sql_editor' }, false],
    ['conn.refreshTable', {}, false],
    ['file.newFunction', { connectionOpen: true, paradigm: 'relational' }, true],
    ['file.newFunction', { connectionOpen: true, capabilities: { routines: false } }, false],
    ['file.newFunction', { connectionOpen: false, capabilities: { routines: true } }, false],
    ['file.newIndex', { connectionOpen: true, activeTabType: 'table_data' }, true],
    ['file.newIndex', { connectionOpen: true, activeTabType: 'table_data', structureLocked: true }, false],
    ['file.newPolicy', { connectionOpen: true, policyTarget: true }, true],
    ['file.newPolicy', { connectionOpen: true, policyTarget: true, structureLocked: true }, true],
    ['file.newPolicy', { connectionOpen: true }, false],
    ['file.newPolicy', { connectionOpen: false, policyTarget: true }, false],
    ['file.newPolicy', { connectionOpen: true, policyTarget: true, modalOpen: true }, false],
    ['file.newIndex', { connectionOpen: true, activeTabType: 'schema_designer', structureLocked: true }, false],
    ['file.newQuery', { connectionOpen: true }, true],
    ['file.newQuery', {}, false],
    ['view.erd', { connectionOpen: true, paradigm: 'relational' }, true],
    ['view.erd', {}, false],
    ['view.platform', { connectionOpen: true, capabilities: { routines: true, platformOverview: true } }, true],
    ['view.platform', { connectionOpen: true }, false],
    ['file.newBucket', { connectionOpen: true, capabilities: { routines: true, platformOverview: true } }, true],
    ['file.newBucket', { connectionOpen: true }, false],
    ['file.newBucket', { connectionOpen: false, capabilities: { routines: true, platformOverview: true } }, false],
    [
      'file.newBucket',
      { connectionOpen: true, modalOpen: true, capabilities: { routines: true, platformOverview: true } },
      false,
    ],
    ['view.platform', { connectionOpen: false, capabilities: { routines: true, platformOverview: true } }, false],
    [
      'view.platform',
      { connectionOpen: true, modalOpen: true, capabilities: { routines: true, platformOverview: true } },
      false,
    ],
    ['view.dashboard', { connectionOpen: true, dashboardLink: true }, true],
    ['view.dashboard', { connectionOpen: true }, false],
    ['view.dashboard', { connectionOpen: false, dashboardLink: true }, false],
    ['view.dashboard', { connectionOpen: true, dashboardLink: true, modalOpen: true }, false],
    ['conn.refreshTable', { activeTabType: 'platform_overview' }, true],
    ['view.toggleSidebar', { connectionOpen: true }, true],
    ['view.toggleSidebar', {}, false],
    ['view.toggleSidebar', { connectionOpen: true, modalOpen: true }, false],
    ['view.palette', { connectionOpen: true }, true],
    ['view.palette', { connectionOpen: false }, true],
    ['app.settings', {}, true],
    ['app.checkUpdates', {}, true],
    ['file.closeWindow', {}, true],
    ['query.run', { activeTabType: 'sql_editor' }, true],
    ['query.run', { activeTabType: 'table_data' }, false],
    ['query.run', {}, false],
    ['query.run', { activeTabType: 'sql_editor', modalOpen: true }, false],
    ['query.runAll', { activeTabType: 'sql_editor' }, true],
    ['query.runAll', { activeTabType: 'table_data' }, false],
    ['query.runAll', {}, false],
    ['query.runAll', { activeTabType: 'sql_editor', modalOpen: true }, false],
    // modal gating
    ['view.erd', { connectionOpen: true, modalOpen: true }, false],
    ['app.settings', { modalOpen: true }, true],
    ['file.closeWindow', { modalOpen: true }, true],
    ['view.palette', { connectionOpen: true, modalOpen: true }, true],
    ['view.palette', { modalOpen: true }, true],
    ['app.checkUpdates', { modalOpen: true }, false],
    // editor commands
    ['file.saveQuery', { activeTabType: 'sql_editor' }, true],
    ['file.saveQuery', { activeTabType: 'table_data' }, false],
    ['file.saveQuery', {}, false],
    ['file.saveQuery', { activeTabType: 'sql_editor', modalOpen: true }, false],
    ['edit.formatSql', { activeTabType: 'sql_editor' }, true],
    ['edit.formatSql', { activeTabType: 'table_data' }, false],
    ['edit.formatSql', {}, false],
    ['edit.formatSql', { activeTabType: 'sql_editor', modalOpen: true }, false],
    ['edit.toggleComment', { activeTabType: 'sql_editor' }, true],
    ['edit.toggleComment', { activeTabType: 'table_data' }, false],
    ['edit.toggleComment', {}, false],
    ['edit.toggleComment', { activeTabType: 'sql_editor', modalOpen: true }, false],
    // tab and pane commands (Phase 2)
    ['file.closeTab', { paneTabCount: 1 }, true],
    ['file.closeTab', { paneTabCount: 0 }, false],
    ['file.closeTab', { paneTabCount: 1, modalOpen: true }, false],
    ['file.closeOthers', { paneTabCount: 2 }, true],
    ['file.closeOthers', { paneTabCount: 1 }, false],
    ['file.closeRight', { paneTabCount: 2 }, true],
    ['file.closeRight', { paneTabCount: 1 }, false],
    ['file.reopenTab', { closedTabCount: 1 }, true],
    ['file.reopenTab', { closedTabCount: 0 }, false],
    ['file.reopenTab', { closedTabCount: 1, modalOpen: true }, false],
    ['view.nextTab', { paneTabCount: 2 }, true],
    ['view.nextTab', { paneTabCount: 1 }, false],
    ['view.prevTab', { paneTabCount: 2 }, true],
    ['view.prevTab', { paneTabCount: 1 }, false],
    ['view.tab.1', { paneTabCount: 1 }, true],
    ['view.tab.1', { paneTabCount: 0 }, false],
    ['view.tab.3', { paneTabCount: 3 }, true],
    ['view.tab.3', { paneTabCount: 2 }, false],
    ['view.tab.8', { paneTabCount: 8 }, true],
    ['view.tab.8', { paneTabCount: 7 }, false],
    ['view.tab.9', { paneTabCount: 1 }, true],
    ['view.tab.9', { paneTabCount: 0 }, false],
    ['view.tab.9', { paneTabCount: 1, modalOpen: true }, false],
    ['view.splitRight', { activeTabType: 'sql_editor' }, true],
    ['view.splitRight', {}, false],
    ['view.splitRight', { activeTabType: 'table_data', modalOpen: true }, false],
    ['view.splitDown', { activeTabType: 'table_data' }, true],
    ['view.splitDown', {}, false],
    ['view.toggleFullscreen', {}, true],
    ['view.toggleFullscreen', { modalOpen: true }, false],
    // grid commands (Phase 3): typingConflict keeps them out of the way of text editing
    ['edit.find', { activeTabType: 'table_data' }, true],
    ['edit.find', { activeTabType: 'table_data', textInputFocused: true }, false],
    ['edit.find', { activeTabType: 'sql_editor' }, false],
    ['edit.find', {}, false],
    ['edit.insertRow', { activeTabType: 'table_data' }, true],
    ['edit.insertRow', { activeTabType: 'table_data', textInputFocused: true }, false],
    ['edit.insertRow', { activeTabType: 'sql_editor' }, false],
    ['edit.deleteRows', { activeTabType: 'table_data', selectedRowCount: 2 }, true],
    ['edit.deleteRows', { activeTabType: 'table_data', selectedRowCount: 0 }, false],
    ['edit.deleteRows', { activeTabType: 'table_data', selectedRowCount: 1, textInputFocused: true }, false],
    ['edit.deleteRows', { activeTabType: 'sql_editor', selectedRowCount: 1 }, false],
    // works from a focused foreign key field, including inside the Insert Row drawer
    ['edit.chooseReferencedRow', { foreignKeyTarget: true }, true],
    ['edit.chooseReferencedRow', { foreignKeyTarget: true, textInputFocused: true }, true],
    ['edit.chooseReferencedRow', { foreignKeyTarget: true, modalOpen: true }, true],
    ['edit.chooseReferencedRow', { activeTabType: 'table_data' }, false],
    ['edit.chooseReferencedRow', {}, false],
    ['edit.openJson', { jsonCell: true }, true],
    ['edit.openJson', { jsonCell: true, modalOpen: true }, false],
    ['edit.openJson', { activeTabType: 'table_data' }, false],
    ['file.import', { activeTabType: 'table_data' }, true],
    ['file.import', { activeTabType: 'table_data', textInputFocused: true }, true],
    ['file.import', { activeTabType: 'table_data', tableReadOnly: true }, false],
    ['file.import', { activeTabType: 'table_data', modalOpen: true }, false],
    ['file.import', { activeTabType: 'sql_editor', sqlResultPresent: true }, false],
    ['file.import', { activeTabType: 'schema_designer' }, false],
    ['file.import', {}, false],
    ['file.export', { activeTabType: 'table_data' }, true],
    ['file.export', { activeTabType: 'table_data', textInputFocused: true }, true],
    ['file.export', { activeTabType: 'sql_editor', sqlResultPresent: true }, true],
    ['file.export', { activeTabType: 'sql_editor', sqlResultPresent: false }, false],
    ['file.export', { activeTabType: 'erd_schema', sqlResultPresent: true }, false],
    ['file.export', {}, false],
    // pending changes
    ['query.commit', { pendingCount: 3 }, true],
    ['query.commit', { pendingCount: 0 }, false],
    ['query.discard', { pendingCount: 1 }, true],
    ['query.discard', { pendingCount: 0 }, false],
    // an open modal disables every Phase 3 command
    ['edit.find', { activeTabType: 'table_data', modalOpen: true }, false],
    ['edit.insertRow', { activeTabType: 'table_data', modalOpen: true }, false],
    ['edit.deleteRows', { activeTabType: 'table_data', selectedRowCount: 1, modalOpen: true }, false],
    ['file.export', { activeTabType: 'table_data', modalOpen: true }, false],
    ['query.commit', { pendingCount: 1, modalOpen: true }, false],
    ['query.discard', { pendingCount: 1, modalOpen: true }, false],
    // connection and schema commands (Phase 4)
    ['file.newConnection', {}, true],
    ['file.newConnection', { connectionOpen: true }, true],
    ['file.newConnection', { modalOpen: true }, false],
    ['file.newTable', { connectionOpen: true }, true],
    ['file.newTable', {}, false],
    ['file.newFunction', { connectionOpen: true, paradigm: 'relational' }, true],
    ['file.newFunction', { connectionOpen: true, modalOpen: true }, false],
    ['file.newView', { connectionOpen: true, paradigm: 'relational' }, true],
    ['file.newView', {}, false],
    ['file.newIndex', { connectionOpen: true, activeTabType: 'table_data' }, true],
    ['file.newIndex', { connectionOpen: true, activeTabType: 'schema_designer' }, true],
    ['file.newIndex', { connectionOpen: true, activeTabType: 'sql_editor' }, false],
    ['file.newIndex', { connectionOpen: true, activeTabType: 'table_data', modalOpen: true }, false],
    ['file.newTable', { connectionOpen: true, modalOpen: true }, false],
    ['conn.switch', {}, true],
    ['conn.switch', { connectionOpen: true }, true],
    ['conn.switch', { connectionOpen: true, modalOpen: true }, false],
    ['conn.back', {}, true],
    ['conn.back', { connectionOpen: true }, true],
    ['conn.back', { connectionOpen: true, modalOpen: true }, false],
    ['conn.edit', { connectionOpen: true }, true],
    ['conn.edit', {}, false],
    ['conn.edit', { connectionOpen: true, modalOpen: true }, false],
    ['conn.reconnect', { connectionOpen: true }, true],
    ['conn.reconnect', {}, false],
    ['conn.reconnect', { connectionOpen: true, modalOpen: true }, false],
    ['conn.disconnect', { connectionOpen: true }, true],
    ['conn.disconnect', {}, false],
    ['conn.disconnect', { connectionOpen: true, modalOpen: true }, false],
    ['conn.refreshSchema', { connectionOpen: true }, true],
    ['conn.refreshSchema', {}, false],
    ['conn.refreshSchema', { connectionOpen: true, modalOpen: true }, false],
    // help commands: always available, except behind a modal
    ['help.docs', {}, true],
    ['help.docs', { connectionOpen: true }, true],
    ['help.docs', { modalOpen: true }, false],
    ['help.whatsNew', {}, true],
    ['help.whatsNew', { modalOpen: true }, false],
    ['help.releaseNotes', {}, true],
    ['help.releaseNotes', { modalOpen: true }, false],
    ['help.reportIssue', {}, true],
    ['help.reportIssue', { modalOpen: true }, false],
    ['help.shortcuts', {}, true],
    ['help.shortcuts', { connectionOpen: true }, true],
    ['help.shortcuts', { modalOpen: true }, false],
  ];
  for (const [id, over, expected] of rows) {
    test(`${id} with ${JSON.stringify(over)} -> ${expected}`, () => {
      expect(isCommandEnabled(commandById(id), ctx(over))).toBe(expected);
    });
  }

  test('typingConflict command is disabled while a text input is focused', () => {
    const cmd: Command = {
      id: 'test.typing',
      enabled: () => true,
      typingConflict: true,
    };
    expect(isCommandEnabled(cmd, ctx())).toBe(true);
    expect(isCommandEnabled(cmd, ctx({ textInputFocused: true }))).toBe(false);
  });

  test('a command without typingConflict stays enabled while typing', () => {
    const cmd: Command = { id: 'test.plain', enabled: () => true };
    expect(isCommandEnabled(cmd, ctx({ textInputFocused: true }))).toBe(true);
  });

  test('allowInModal command still respects its own enabled predicate', () => {
    const cmd: Command = {
      id: 'test.modal',
      enabled: (c) => c.connectionOpen,
      allowInModal: true,
    };
    expect(isCommandEnabled(cmd, ctx({ modalOpen: true }))).toBe(false);
    expect(isCommandEnabled(cmd, ctx({ modalOpen: true, connectionOpen: true }))).toBe(true);
  });
});

const menuState = (c: CommandContext, commands?: readonly Command[]) => menuStateWith(c, tEn, commands);

describe('menuState', () => {
  test('covers every command in enabled and labels', () => {
    const state = menuState(ctx());
    for (const c of COMMANDS) {
      expect(typeof state.enabled[c.id]).toBe('boolean');
      expect(state.labels[c.id]).toBe(commandLabel(c.id, tEn, EMPTY_CONTEXT));
    }
  });

  test('enabled map reflects the context', () => {
    const state = menuState(ctx({ connectionOpen: true, paradigm: 'relational', activeTabType: 'table_data' }));
    expect(state.enabled['conn.refreshTable']).toBe(true);
    expect(state.enabled['view.erd']).toBe(true);
    expect(menuState(ctx()).enabled['view.erd']).toBe(false);
  });

  test('dynamicLabel overrides the catalog label', () => {
    const cmds: Command[] = [
      {
        id: 'test.run',
        dynamicLabel: (c) => (c.sqlSelectionPresent ? 'Run Selection' : 'Run Statement'),
        enabled: () => true,
      },
      { id: 'file.newQuery', enabled: () => true },
    ];
    expect(menuState(ctx({ sqlSelectionPresent: true }), cmds).labels).toEqual({
      'test.run': 'Run Selection',
      'file.newQuery': 'New Query Tab',
    });
    expect(menuState(ctx(), cmds).labels['test.run']).toBe('Run Statement');
  });

  test('labels follow the language, variants included', () => {
    const pt = menuStateWith(ctx({ paradigm: 'document', activeTabType: 'collection_documents' }), translatorFor('pt-BR').t);
    expect(pt.labels['file.newTable']).toBe('Nova coleção…');
    expect(pt.labels['view.tab.1']).toBe('Aba 1');
    const es = menuStateWith(ctx({ sqlSelectionPresent: true }), translatorFor('es').t);
    expect(es.labels['query.run']).toBe('Ejecutar selección');
    expect(es.labels['view.tab.9']).toBe('Última pestaña');
  });

  test('query.run is labelled Run Selection only while the editor has a selection', () => {
    expect(menuState(ctx({ sqlSelectionPresent: true })).labels['query.run']).toBe('Run Selection');
    expect(menuState(ctx({ sqlSelectionPresent: false })).labels['query.run']).toBe('Run Statement');
    expect(menuState(ctx()).labels['query.runAll']).toBe('Run All');
  });

  test('run commands act inside the editor, so typing does not disable them', () => {
    const state = menuState(ctx({ activeTabType: 'sql_editor', textInputFocused: true }));
    expect(state.enabled['query.run']).toBe(true);
    expect(state.enabled['query.runAll']).toBe(true);
  });

  test('save, format and comment act inside the editor, so typing does not disable them', () => {
    const state = menuState(ctx({ activeTabType: 'sql_editor', textInputFocused: true }));
    expect(state.enabled['file.saveQuery']).toBe(true);
    expect(state.enabled['edit.formatSql']).toBe(true);
    expect(state.enabled['edit.toggleComment']).toBe(true);
  });

  test('typingConflict commands are disabled in menuState while typing', () => {
    const cmds: Command[] = [
      { id: 'test.typing', label: 'T', enabled: () => true, typingConflict: true },
    ];
    expect(menuState(ctx(), cmds).enabled['test.typing']).toBe(true);
    expect(menuState(ctx({ textInputFocused: true }), cmds).enabled['test.typing']).toBe(false);
  });
});

describe('menuState for realistic app contexts', () => {
  const sqlTabOpen = ctx({
    activeTabType: 'sql_editor',
    connectionOpen: true,
    paradigm: 'relational',
    tabCount: 1,
    paneTabCount: 1,
    pendingCount: 0,
    modalOpen: false,
  });
  const enabledIds = (c: CommandContext) =>
    Object.entries(menuState(c).enabled)
      .filter(([, on]) => on)
      .map(([id]) => id)
      .sort();

  test('SQL tab, connection open, nothing pending, no modal', () => {
    expect(enabledIds(sqlTabOpen)).toEqual(
      [
        'app.settings',
        'app.themes',
        'file.newTheme',
        'view.toggleTheme',
        'view.textLarger',
        'view.textSmaller',
        'view.textReset',
        'view.resetAppearance',
        'app.checkUpdates',
        'app.quit',
        'file.newQuery',
        'file.newConnection',
        'file.newTable',
        'file.newView',
        'file.newFunction',
        'file.saveQuery',
        'edit.formatSql',
        'edit.toggleComment',
        'file.closeWindow',
        'conn.switch',
        'conn.back',
        'conn.edit',
        'conn.reconnect',
        'conn.disconnect',
        'conn.refreshSchema',
        'query.run',
        'query.runAll',
        'query.review',
        'view.palette',
        'view.toggleSidebar',
        'view.erd',
        'view.metrics',
        'view.activity',
        'file.closeTab',
        'view.tab.1',
        'view.tab.9',
        'view.splitRight',
        'view.splitDown',
        'view.toggleFullscreen',
        'help.docs',
        'help.whatsNew',
        'help.releaseNotes',
        'help.reportIssue',
        'help.shortcuts',
      ].sort(),
    );
    expect(menuState(sqlTabOpen).enabled['conn.refreshTable']).toBe(false);
  });

  test('a table_data tab enables Refresh Table', () => {
    expect(menuState({ ...sqlTabOpen, activeTabType: 'table_data' }).enabled['conn.refreshTable']).toBe(true);
  });

  test('a table_data tab with a row selection and staged changes enables the grid and pending commands', () => {
    const tableTab = { ...sqlTabOpen, activeTabType: 'table_data' as const, selectedRowCount: 1, pendingCount: 2 };
    const state = menuState(tableTab);
    for (const id of ['edit.find', 'edit.insertRow', 'edit.deleteRows', 'file.export', 'query.commit', 'query.discard']) {
      expect(state.enabled[id]).toBe(true);
    }
    const typing = menuState({ ...tableTab, textInputFocused: true });
    expect(typing.enabled['edit.find']).toBe(false);
    expect(typing.enabled['edit.insertRow']).toBe(false);
    expect(typing.enabled['edit.deleteRows']).toBe(false);
    expect(typing.enabled['file.export']).toBe(true);
    expect(typing.enabled['query.commit']).toBe(true);
  });

  test('an open modal leaves only the allowInModal commands enabled', () => {
    expect(enabledIds({ ...sqlTabOpen, activeTabType: 'table_data', modalOpen: true })).toEqual(
      [
        'app.quit',
        'app.settings',
        'app.themes',
        'file.newTheme',
        'view.toggleTheme',
        'view.textLarger',
        'view.textSmaller',
        'view.textReset',
        'view.resetAppearance',
        'file.closeWindow',
        'view.palette',
      ].sort(),
    );
  });

  test('no connection leaves only the connection-independent commands enabled', () => {
    expect(enabledIds(ctx())).toEqual(
      [
        'app.settings',
        'app.themes',
        'file.newTheme',
        'view.toggleTheme',
        'view.textLarger',
        'view.textSmaller',
        'view.textReset',
        'view.resetAppearance',
        'app.checkUpdates',
        'app.quit',
        'file.closeWindow',
        'view.palette',
        'view.toggleFullscreen',
        'file.newConnection',
        'conn.switch',
        'conn.back',
        'help.docs',
        'help.whatsNew',
        'help.releaseNotes',
        'help.reportIssue',
        'help.shortcuts',
      ].sort(),
    );
  });

  test('the command palette stays available on the connection picker (no connection)', () => {
    const state = menuState(ctx({ connectionOpen: false }));
    expect(state.enabled['view.palette']).toBe(true);
    for (const id of ['view.erd', 'view.toggleSidebar', 'view.metrics', 'view.activity', 'file.newQuery', 'query.review']) {
      expect(state.enabled[id]).toBe(false);
    }
  });
});

describe('the Project Overview commands', () => {
  test('Refresh Table reads Refresh Overview on the overview tab', () => {
    expect(commandLabel('conn.refreshTable', tEn, ctx({ activeTabType: 'platform_overview' }))).toBe('Refresh Overview');
  });

  test('View Project Overview is bound to CmdOrCtrl+Alt+P', () => {
    expect(commandById('view.platform').accelerator).toBe('CmdOrCtrl+Alt+P');
    expect(commandLabel('view.platform', tEn)).toBe('Project Overview');
    expect(commandById('view.dashboard').accelerator).toBe('CmdOrCtrl+Alt+O');
    expect(commandLabel('view.dashboard', tEn)).toBe('Open Supabase Dashboard');
  });
});

describe('shortcutLabel', () => {
  test('formats the accelerator for macOS', () => {
    expect(shortcutLabel('file.newQuery', 'macos')).toBe('⌘T');
    expect(shortcutLabel('view.erd', 'macos')).toBe('⇧⌘E');
  });

  test('formats the run accelerators', () => {
    expect(shortcutLabel('query.run', 'macos')).toBe('⌘↵');
    expect(shortcutLabel('query.runAll', 'macos')).toBe('⇧⌘↵');
    expect(shortcutLabel('query.run', 'windows')).toBe('Ctrl+Enter');
    expect(shortcutLabel('query.runAll', 'linux')).toBe('Ctrl+Shift+Enter');
  });

  test('formats the accelerator for other platforms', () => {
    expect(shortcutLabel('file.newQuery', 'windows')).toBe('Ctrl+T');
    expect(shortcutLabel('view.erd', 'linux')).toBe('Ctrl+Shift+E');
  });

  test('formats the tab and pane accelerators', () => {
    expect(shortcutLabel('file.closeTab', 'macos')).toBe('⌘W');
    expect(shortcutLabel('file.closeOthers', 'macos')).toBe('⌥⌘W');
    expect(shortcutLabel('file.reopenTab', 'macos')).toBe('⇧⌘T');
    expect(shortcutLabel('view.nextTab', 'macos')).toBe('⇧⌘]');
    expect(shortcutLabel('view.prevTab', 'macos')).toBe('⇧⌘[');
    expect(shortcutLabel('view.tab.1', 'macos')).toBe('⌘1');
    expect(shortcutLabel('view.tab.9', 'macos')).toBe('⌘9');
    expect(shortcutLabel('view.splitRight', 'macos')).toBe('⌥⌘\\');
    expect(shortcutLabel('view.splitRight', 'windows')).toBe('Ctrl+Alt+\\');
    expect(shortcutLabel('view.nextTab', 'linux')).toBe('Ctrl+Tab');
    expect(shortcutLabel('file.closeRight', 'macos')).toBe('');
    expect(shortcutLabel('view.splitDown', 'macos')).toBe('');
  });

  test('formats the editor accelerators', () => {
    expect(shortcutLabel('file.saveQuery', 'macos')).toBe('⌘S');
    expect(shortcutLabel('edit.formatSql', 'macos')).toBe('⇧⌘F');
    expect(shortcutLabel('edit.toggleComment', 'macos')).toBe('⌘/');
    expect(shortcutLabel('file.saveQuery', 'windows')).toBe('Ctrl+S');
    expect(shortcutLabel('edit.toggleComment', 'linux')).toBe('Ctrl+/');
  });

  test('formats the grid and pending-change accelerators', () => {
    expect(shortcutLabel('edit.find', 'macos')).toBe('⌘F');
    expect(shortcutLabel('edit.insertRow', 'macos')).toBe('⌘I');
    expect(shortcutLabel('edit.deleteRows', 'macos')).toBe('⌘⌫');
    expect(shortcutLabel('file.export', 'macos')).toBe('⌘E');
    expect(shortcutLabel('query.commit', 'macos')).toBe('⇧⌘S');
    expect(shortcutLabel('query.discard', 'macos')).toBe('');
    expect(shortcutLabel('edit.deleteRows', 'windows')).toBe('Delete');
  });

  test('formats the connection and schema accelerators', () => {
    expect(shortcutLabel('file.newConnection', 'macos')).toBe('⌘N');
    expect(shortcutLabel('file.newTable', 'macos')).toBe('⇧⌘N');
    expect(shortcutLabel('conn.refreshSchema', 'macos')).toBe('⇧⌘R');
    expect(shortcutLabel('file.newConnection', 'windows')).toBe('Ctrl+N');
    expect(shortcutLabel('conn.refreshSchema', 'linux')).toBe('Ctrl+Shift+R');
    for (const id of ['conn.switch', 'conn.back', 'conn.edit', 'conn.reconnect', 'conn.disconnect']) {
      expect(shortcutLabel(id, 'macos')).toBe('');
    }
  });

  test('is empty when the command has no accelerator', () => {
    expect(shortcutLabel('app.checkUpdates', 'macos')).toBe('');
  });

  test('defaults to the current platform', () => {
    expect(shortcutLabel('file.newQuery')).toBe(shortcutLabel('file.newQuery', currentPlatform()));
  });
});

describe('currentPlatform', () => {
  test('detects the platform from navigator.userAgent, defaulting to macos without a browser', () => {
    const g = globalThis as { navigator?: unknown };
    const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    const setUa = (userAgent: string) =>
      Object.defineProperty(globalThis, 'navigator', { value: { userAgent }, configurable: true, writable: true });
    try {
      setUa('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)');
      expect(currentPlatform()).toBe('macos');
      setUa('Mozilla/5.0 (Windows NT 10.0; Win64; x64)');
      expect(currentPlatform()).toBe('windows');
      setUa('Mozilla/5.0 (X11; Linux x86_64)');
      expect(currentPlatform()).toBe('linux');
      setUa('Bun/1.3.11');
      expect(currentPlatform()).toBe('macos');
      delete g.navigator;
      expect(currentPlatform()).toBe('macos');
    } finally {
      if (original) Object.defineProperty(globalThis, 'navigator', original);
      else delete g.navigator;
    }
  });
});

describe('paradigm gating', () => {
  const doc = (over: Partial<CommandContext> = {}) =>
    ctx({ connectionOpen: true, paradigm: 'document', ...over });
  const rel = (over: Partial<CommandContext> = {}) =>
    ctx({ connectionOpen: true, paradigm: 'relational', ...over });
  const on = (id: string, c: CommandContext) => isCommandEnabled(commandById(id), c);
  const label = (id: string, c: CommandContext) => commandLabel(id, tEn, c);

  test('edit.editDocument needs one selected document in a collection tab', () => {
    const cmd = commandById('edit.editDocument');
    expect(commandLabel(cmd.id, tEn)).toBe('Edit Document…');
    expect(cmd.accelerator).toBe('CmdOrCtrl+Alt+E');
    expect(on('edit.editDocument', doc({ activeTabType: 'collection_documents', selectedRowCount: 1 }))).toBe(true);
    expect(on('edit.editDocument', doc({ activeTabType: 'collection_documents', selectedRowCount: 2 }))).toBe(false);
    expect(on('edit.editDocument', doc({ activeTabType: 'collection_documents', selectedRowCount: 0 }))).toBe(false);
    expect(on('edit.editDocument', rel({ activeTabType: 'table_data', selectedRowCount: 1 }))).toBe(false);
  });

  test('edit.insertDocumentJson needs a writable collection tab', () => {
    const cmd = commandById('edit.insertDocumentJson');
    expect(commandLabel(cmd.id, tEn)).toBe('Insert Document as JSON…');
    expect(cmd.accelerator).toBe('CmdOrCtrl+Alt+J');
    const tab = (over: Partial<CommandContext>) => doc({ activeTabType: 'collection_documents', ...over });
    expect(on('edit.insertDocumentJson', tab({}))).toBe(true);
    expect(on('edit.insertDocumentJson', tab({ selectedRowCount: 2 }))).toBe(true);
    // Views and time-series collections report themselves read-only (`collectionWritable`).
    expect(on('edit.insertDocumentJson', tab({ collectionReadOnly: true }))).toBe(false);
    expect(on('edit.insertDocumentJson', tab({ modalOpen: true }))).toBe(false);
    expect(on('edit.insertDocumentJson', doc({ activeTabType: 'document_query' }))).toBe(false);
    expect(on('edit.insertDocumentJson', rel({ activeTabType: 'table_data' }))).toBe(false);
  });

  test('edit.copyDocument needs exactly one selected document in a collection tab, read-only or not', () => {
    const cmd = commandById('edit.copyDocument');
    expect(commandLabel(cmd.id, tEn)).toBe('Copy Document');
    expect(cmd.accelerator).toBe('CmdOrCtrl+Alt+C');
    const tab = (over: Partial<CommandContext>) =>
      doc({ activeTabType: 'collection_documents', selectedRowCount: 1, ...over });
    expect(on('edit.copyDocument', tab({}))).toBe(true);
    expect(on('edit.copyDocument', tab({ collectionReadOnly: true }))).toBe(true);
    expect(on('edit.copyDocument', tab({ selectedRowCount: 2 }))).toBe(false);
    expect(on('edit.copyDocument', tab({ selectedRowCount: 0 }))).toBe(false);
    expect(on('edit.copyDocument', rel({ activeTabType: 'table_data', selectedRowCount: 1 }))).toBe(false);
  });

  test('edit.copyQuery needs a collection tab, whatever is selected', () => {
    const cmd = commandById('edit.copyQuery');
    expect(commandLabel(cmd.id, tEn)).toBe('Copy Query as mongosh');
    expect(cmd.accelerator).toBe('CmdOrCtrl+Alt+Y');
    const tab = (over: Partial<CommandContext>) => doc({ activeTabType: 'collection_documents', ...over });
    expect(on('edit.copyQuery', tab({}))).toBe(true);
    expect(on('edit.copyQuery', tab({ selectedRowCount: 3, collectionReadOnly: true }))).toBe(true);
    expect(on('edit.copyQuery', doc({ activeTabType: 'document_query' }))).toBe(false);
    expect(on('edit.copyQuery', rel({ activeTabType: 'table_data' }))).toBe(false);
  });

  test('view.toggleFieldExpansion needs an expandable field in a collection tab', () => {
    const cmd = commandById('view.toggleFieldExpansion');
    expect(commandLabel(cmd.id, tEn)).toBe('Expand or Collapse Field');
    expect(cmd.accelerator).toBe('CmdOrCtrl+Alt+X');
    const collection = (over: Partial<CommandContext>) => doc({ activeTabType: 'collection_documents', ...over });
    expect(on('view.toggleFieldExpansion', collection({ fieldExpandable: true }))).toBe(true);
    expect(on('view.toggleFieldExpansion', collection({ fieldExpandable: false }))).toBe(false);
    // A read-only collection (a view) can still be looked at field by field.
    expect(on('view.toggleFieldExpansion', collection({ fieldExpandable: true, collectionReadOnly: true }))).toBe(true);
    expect(on('view.toggleFieldExpansion', collection({ fieldExpandable: true, modalOpen: true }))).toBe(false);
    expect(on('view.toggleFieldExpansion', doc({ activeTabType: 'document_query', fieldExpandable: true }))).toBe(false);
    expect(on('view.toggleFieldExpansion', rel({ activeTabType: 'table_data', fieldExpandable: true }))).toBe(false);
  });

  test('New Table becomes New Collection for document engines', () => {
    expect(label('file.newTable', doc())).toBe('New Collection…');
    expect(label('file.newTable', rel())).toBe('New Table…');
    expect(label('file.newTable', ctx())).toBe('New Table…');
  });

  const RELATIONAL_ONLY = ['file.newView', 'file.newFunction', 'view.erd', 'view.metrics'];

  test('views, functions, the ERD and metrics are disabled for document engines', () => {
    for (const id of RELATIONAL_ONLY) {
      expect(on(id, doc())).toBe(false);
      expect(on(id, rel())).toBe(true);
    }
  });

  test('relational-only commands are disabled for any other paradigm, not only document', () => {
    const other = ctx({ connectionOpen: true, paradigm: 'keyvalue' as Paradigm });
    for (const id of RELATIONAL_ONLY) expect(on(id, other)).toBe(false);
    for (const id of RELATIONAL_ONLY) expect(on(id, ctx({ connectionOpen: false, paradigm: 'relational' }))).toBe(false);
  });

  test('Review Pending Changes opens for any open connection', () => {
    expect(on('query.review', doc())).toBe(true);
    expect(on('query.review', doc({ activeTabType: 'document_query' }))).toBe(true);
    expect(on('query.review', rel())).toBe(true);
    expect(on('query.review', ctx({ connectionOpen: true, paradigm: 'keyvalue' as Paradigm }))).toBe(true);
    expect(on('query.review', ctx({ connectionOpen: false, paradigm: 'relational' }))).toBe(false);
  });

  test('the Pending Changes button and palette entry are offered on every open connection', () => {
    expect(isCommandAvailable('query.review', doc())).toBe(true);
    expect(isCommandAvailable('query.review', rel())).toBe(true);
    expect(isCommandAvailable('query.review', ctx())).toBe(false);
  });

  test('an open dialog disables a command without making it unavailable', () => {
    expect(on('query.review', doc({ modalOpen: true }))).toBe(false);
    expect(isCommandAvailable('query.review', doc({ modalOpen: true }))).toBe(true);
  });

  test('New Index works on collection tabs', () => {
    expect(on('file.newIndex', doc({ activeTabType: 'collection_documents' }))).toBe(true);
    expect(on('file.newIndex', rel({ activeTabType: 'table_data' }))).toBe(true);
    expect(on('file.newIndex', doc({ activeTabType: 'document_query' }))).toBe(false);
  });

  test('a read-only collection tab (view or time-series) disables document writes', () => {
    const tab = (over: Partial<CommandContext>) =>
      doc({ activeTabType: 'collection_documents', selectedRowCount: 1, ...over });
    for (const id of ['edit.insertRow', 'edit.editDocument', 'edit.deleteRows', 'file.import']) {
      expect(on(id, tab({}))).toBe(true);
      expect(on(id, tab({ collectionReadOnly: true }))).toBe(false);
    }
    expect(on('edit.find', tab({ collectionReadOnly: true }))).toBe(true);
    expect(on('conn.refreshTable', tab({ collectionReadOnly: true }))).toBe(true);
    expect(on('file.export', tab({ collectionReadOnly: true }))).toBe(true);
  });

  test('New Index is disabled on a collection tab whose indexes cannot be managed (a view)', () => {
    const tab = (over: Partial<CommandContext>) => doc({ activeTabType: 'collection_documents', ...over });
    expect(on('file.newIndex', tab({ collectionIndexesReadOnly: true }))).toBe(false);
    // Time-series take secondary indexes though their documents are read-only here.
    expect(on('file.newIndex', tab({ collectionReadOnly: true }))).toBe(true);
  });

  test('collection flags never touch relational tabs', () => {
    const t = rel({ activeTabType: 'table_data', selectedRowCount: 1, collectionReadOnly: true, collectionIndexesReadOnly: true });
    for (const id of ['edit.insertRow', 'edit.deleteRows', 'file.newIndex']) expect(on(id, t)).toBe(true);
  });

  test('file.export works on collection tabs and still needs a result on relational editors', () => {
    expect(on('file.export', doc({ activeTabType: 'collection_documents' }))).toBe(true);
    expect(on('file.export', doc({ activeTabType: 'collection_documents', modalOpen: true }))).toBe(false);
    expect(on('file.export', rel({ activeTabType: 'table_data' }))).toBe(true);
    expect(on('file.export', rel({ activeTabType: 'sql_editor', sqlResultPresent: false }))).toBe(false);
  });

  test('grid commands extend to collection tabs with document labels', () => {
    const c = doc({ activeTabType: 'collection_documents', selectedRowCount: 1 });
    expect(on('edit.insertRow', c)).toBe(true);
    expect(on('edit.find', c)).toBe(true);
    expect(on('edit.deleteRows', c)).toBe(true);
    expect(on('edit.deleteRows', doc({ activeTabType: 'collection_documents' }))).toBe(false);
    expect(on('conn.refreshTable', c)).toBe(true);
    expect(label('edit.insertRow', c)).toBe('Insert Document…');
    expect(label('edit.deleteRows', c)).toBe('Delete Documents');
    expect(label('edit.find', c)).toBe('Filter Documents…');
    expect(label('conn.refreshTable', c)).toBe('Refresh Collection');
    const t = rel({ activeTabType: 'table_data' });
    expect(label('edit.insertRow', t)).toBe('Insert Row');
    expect(label('edit.deleteRows', t)).toBe('Delete Selected Rows');
    expect(label('edit.find', t)).toBe('Find in Table…');
    expect(label('conn.refreshTable', t)).toBe('Refresh Table');
  });

  test('query commands also run on document query tabs', () => {
    const q = doc({ activeTabType: 'document_query' });
    for (const id of ['query.run', 'query.runAll', 'file.saveQuery', 'edit.toggleComment']) {
      expect(on(id, q)).toBe(true);
    }
    for (const id of ['edit.formatSql', 'query.commit']) {
      expect(on(id, doc({ activeTabType: 'document_query' }))).toBe(false);
    }
    expect(on('edit.find', q)).toBe(false);
  });
});

describe('command labels', () => {
  for (const locale of ['en', 'pt-BR', 'es'] as const) {
    test(`every command has a ${locale} label`, () => {
      const translator = translatorFor(locale);
      for (const c of COMMANDS) expect(translator.has(`commands.${c.id}`)).toBe(true);
      for (const c of COMMANDS) expect(commandLabel(c.id, translator.t)).not.toBe(`commands.${c.id}`);
    });
  }

  test('no command id is also the namespace of another', () => {
    const ids = new Set(COMMANDS.map((c) => c.id));
    for (const id of ids) {
      for (const other of ids) expect(other.startsWith(`${id}.`)).toBe(false);
    }
  });
});
