import { describe, expect, test } from 'bun:test';
import { tEn, translatorFor } from '../../i18n';
import { buildMenuModel, type MenuNode } from './menuModel';
import { adaptMenuModel } from './platformAdapter';
import { COMMANDS } from './registry';

function walk(nodes: MenuNode[], visit: (node: MenuNode) => void): void {
  for (const node of nodes) {
    visit(node);
    if (node.kind === 'submenu') walk(node.items, visit);
  }
}

function itemIds(nodes: MenuNode[]): string[] {
  const ids: string[] = [];
  walk(nodes, (n) => {
    if (n.kind === 'item') ids.push(n.commandId);
  });
  return ids;
}

function submenu(model: MenuNode[], id: string): Extract<MenuNode, { kind: 'submenu' }> {
  const found = model.find((n) => n.kind === 'submenu' && n.id === id);
  if (!found || found.kind !== 'submenu') throw new Error(`no submenu ${id}`);
  return found;
}

const HELP_ITEMS: MenuNode[] = [
  { kind: 'item', commandId: 'help.docs' },
  { kind: 'item', commandId: 'help.whatsNew' },
  { kind: 'item', commandId: 'help.releaseNotes' },
  { kind: 'item', commandId: 'help.reportIssue' },
  { kind: 'separator' },
  { kind: 'item', commandId: 'help.shortcuts' },
];

describe('buildMenuModel', () => {
  test('top-level submenu ids on macOS', () => {
    const ids = buildMenuModel(tEn).map((n) => (n.kind === 'submenu' ? n.id : n.kind));
    expect(ids).toEqual(['app', 'file', 'edit', 'query', 'connection', 'view', 'window', 'help']);
  });

  test('submenu labels and window and help roles', () => {
    const model = buildMenuModel(tEn);
    expect(model.map((n) => (n.kind === 'submenu' ? n.label : ''))).toEqual([
      'Bizzi DB',
      'File',
      'Edit',
      'Query',
      'Connection',
      'View',
      'Window',
      'Help',
    ]);
    expect(submenu(model, 'window').role).toBe('window');
    expect(submenu(model, 'help').role).toBe('help');
  });

  test('submenu labels follow the language', () => {
    const labels = (locale: 'pt-BR' | 'es') =>
      buildMenuModel(translatorFor(locale).t).map((n) => (n.kind === 'submenu' ? n.label : ''));
    expect(labels('pt-BR')).toEqual([
      'Bizzi DB',
      'Arquivo',
      'Editar',
      'Consulta',
      'Conexão',
      'Visualizar',
      'Janela',
      'Ajuda',
    ]);
    expect(labels('es')).toEqual([
      'Bizzi DB',
      'Archivo',
      'Edición',
      'Consulta',
      'Conexión',
      'Visualización',
      'Ventana',
      'Ayuda',
    ]);
  });

  test('every command appears in the model exactly once and every item is registered', () => {
    const ids = itemIds(buildMenuModel(tEn));
    const known = new Set(COMMANDS.map((c) => c.id));
    for (const id of ids) expect(known.has(id)).toBe(true);
    // macOS keeps the predefined full screen item; Windows and Linux get the command from the adapter.
    // app.quit is likewise added by the Linux adapter only.
    const inModel = COMMANDS.filter((c) => c.id !== 'view.toggleFullscreen' && c.id !== 'app.quit');
    for (const cmd of inModel) {
      expect(ids.filter((id) => id === cmd.id).length).toBe(1);
    }
    expect(ids.length).toBe(inModel.length);
  });

  test('edit submenu begins with predefined undo', () => {
    expect(submenu(buildMenuModel(tEn), 'edit').items[0]).toEqual({ kind: 'predefined', item: 'undo' });
  });

  test('edit submenu holds the standard items, the grid commands, then toggle comment and format SQL', () => {
    expect(submenu(buildMenuModel(tEn), 'edit').items).toEqual([
      { kind: 'predefined', item: 'undo' },
      { kind: 'predefined', item: 'redo' },
      { kind: 'separator' },
      { kind: 'predefined', item: 'cut' },
      { kind: 'predefined', item: 'copy' },
      { kind: 'predefined', item: 'paste' },
      { kind: 'separator' },
      { kind: 'predefined', item: 'selectAll' },
      { kind: 'separator' },
      { kind: 'item', commandId: 'edit.find' },
      { kind: 'item', commandId: 'edit.insertRow' },
      { kind: 'item', commandId: 'edit.insertDocumentJson' },
      { kind: 'item', commandId: 'edit.editDocument' },
      { kind: 'item', commandId: 'edit.copyDocument' },
      { kind: 'item', commandId: 'edit.copyQuery' },
      { kind: 'item', commandId: 'edit.deleteRows' },
      { kind: 'item', commandId: 'edit.chooseReferencedRow' },
      { kind: 'item', commandId: 'edit.openJson' },
      { kind: 'separator' },
      { kind: 'item', commandId: 'edit.toggleComment' },
      { kind: 'item', commandId: 'edit.formatSql' },
    ]);
  });

  test('query submenu holds run, run all, a separator, then commit, discard and review pending changes', () => {
    expect(submenu(buildMenuModel(tEn), 'query').items).toEqual([
      { kind: 'item', commandId: 'query.run' },
      { kind: 'item', commandId: 'query.runAll' },
      { kind: 'separator' },
      { kind: 'item', commandId: 'query.commit' },
      { kind: 'item', commandId: 'query.discard' },
      { kind: 'item', commandId: 'query.review' },
    ]);
  });

  test('file submenu holds the new items, save and export, the close/reopen tab group, then close window', () => {
    expect(submenu(buildMenuModel(tEn), 'file').items).toEqual([
      { kind: 'item', commandId: 'file.newQuery' },
      { kind: 'item', commandId: 'file.newConnection' },
      { kind: 'item', commandId: 'file.newTable' },
      { kind: 'item', commandId: 'file.newView' },
      { kind: 'item', commandId: 'file.newFunction' },
      { kind: 'item', commandId: 'file.newIndex' },
      { kind: 'item', commandId: 'file.newPolicy' },
      { kind: 'item', commandId: 'file.newBucket' },
      { kind: 'item', commandId: 'file.newTheme' },
      { kind: 'separator' },
      { kind: 'item', commandId: 'file.saveQuery' },
      { kind: 'item', commandId: 'file.import' },
      { kind: 'item', commandId: 'file.export' },
      { kind: 'separator' },
      { kind: 'item', commandId: 'file.closeTab' },
      { kind: 'item', commandId: 'file.closeOthers' },
      { kind: 'item', commandId: 'file.closeRight' },
      { kind: 'item', commandId: 'file.reopenTab' },
      { kind: 'separator' },
      { kind: 'item', commandId: 'file.closeWindow' },
    ]);
  });

  test('connection submenu holds switch, back, edit, reconnect, disconnect, then the refresh commands', () => {
    expect(submenu(buildMenuModel(tEn), 'connection').items).toEqual([
      { kind: 'item', commandId: 'conn.switch' },
      { kind: 'item', commandId: 'conn.back' },
      { kind: 'item', commandId: 'conn.edit' },
      { kind: 'separator' },
      { kind: 'item', commandId: 'conn.reconnect' },
      { kind: 'item', commandId: 'conn.disconnect' },
      { kind: 'separator' },
      { kind: 'item', commandId: 'conn.refreshSchema' },
      { kind: 'item', commandId: 'conn.refreshTable' },
    ]);
  });

  test('view submenu holds the palette, sidebar toggle, panels, tab navigation, the Go to Tab submenu, splits, appearance and fullscreen', () => {
    const goToTab: MenuNode = {
      kind: 'submenu',
      id: 'view.goToTab',
      label: 'Go to Tab',
      items: [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({ kind: 'item', commandId: `view.tab.${n}` })),
    };
    expect(submenu(buildMenuModel(tEn), 'view').items).toEqual([
      { kind: 'item', commandId: 'view.palette' },
      { kind: 'item', commandId: 'view.toggleSidebar' },
      { kind: 'separator' },
      { kind: 'item', commandId: 'view.erd' },
      { kind: 'item', commandId: 'view.platform' },
      { kind: 'item', commandId: 'view.dashboard' },
      { kind: 'item', commandId: 'view.metrics' },
      { kind: 'item', commandId: 'view.activity' },
      { kind: 'separator' },
      { kind: 'item', commandId: 'view.nextTab' },
      { kind: 'item', commandId: 'view.prevTab' },
      goToTab,
      { kind: 'separator' },
      { kind: 'item', commandId: 'view.splitRight' },
      { kind: 'item', commandId: 'view.splitDown' },
      { kind: 'separator' },
      { kind: 'item', commandId: 'view.toggleFieldExpansion' },
      { kind: 'separator' },
      { kind: 'item', commandId: 'view.toggleTheme' },
      { kind: 'item', commandId: 'view.textLarger' },
      { kind: 'item', commandId: 'view.textSmaller' },
      { kind: 'item', commandId: 'view.textReset' },
      { kind: 'item', commandId: 'view.resetAppearance' },
      { kind: 'separator' },
      { kind: 'predefined', item: 'fullscreen' },
    ]);
  });

  test('the Go to Tab submenu has nine items, reached by the recursive walker', () => {
    const view = submenu(buildMenuModel(tEn), 'view');
    const goToTab = view.items.find((n) => n.kind === 'submenu' && n.id === 'view.goToTab');
    if (!goToTab || goToTab.kind !== 'submenu') throw new Error('no Go to Tab submenu');
    expect(goToTab.items).toHaveLength(9);
    expect(itemIds([view]).filter((id) => id.startsWith('view.tab.'))).toHaveLength(9);
  });

  test('app submenu shape', () => {
    expect(submenu(buildMenuModel(tEn), 'app').items).toEqual([
      { kind: 'predefined', item: 'about' },
      { kind: 'item', commandId: 'app.checkUpdates' },
      { kind: 'separator' },
      { kind: 'item', commandId: 'app.settings' },
      { kind: 'item', commandId: 'app.themes' },
      { kind: 'separator' },
      { kind: 'predefined', item: 'services' },
      { kind: 'separator' },
      { kind: 'predefined', item: 'hide' },
      { kind: 'predefined', item: 'hideOthers' },
      { kind: 'predefined', item: 'showAll' },
      { kind: 'separator' },
      { kind: 'predefined', item: 'quit' },
    ]);
  });

  test('help submenu holds the links, a separator, then Keyboard Shortcuts', () => {
    expect(submenu(buildMenuModel(tEn), 'help').items).toEqual(HELP_ITEMS);
  });
});

describe('adaptMenuModel', () => {
  test('macos returns an equal model', () => {
    const model = buildMenuModel(tEn);
    expect(adaptMenuModel(model, 'macos', tEn)).toEqual(model);
  });

  test('macos keeps the predefined full screen item', () => {
    expect(submenu(adaptMenuModel(buildMenuModel(tEn), 'macos', tEn), 'view').items).toContainEqual({
      kind: 'predefined',
      item: 'fullscreen',
    });
  });

  for (const platform of ['windows', 'linux'] as const) {
    describe(platform, () => {
      test('replaces the predefined full screen item with the registry command', () => {
        const items = submenu(adaptMenuModel(buildMenuModel(tEn), platform, tEn), 'view').items;
        expect(items).toContainEqual({ kind: 'item', commandId: 'view.toggleFullscreen' });
        expect(items).not.toContainEqual({ kind: 'predefined', item: 'fullscreen' });
      });

      test('removes the app submenu', () => {
        const out = adaptMenuModel(buildMenuModel(tEn), platform, tEn);
        expect(out.some((n) => n.kind === 'submenu' && n.id === 'app')).toBe(false);
        expect(out.map((n) => (n.kind === 'submenu' ? n.id : n.kind))).toEqual([
          'file',
          'edit',
          'query',
          'connection',
          'view',
          'window',
          'help',
        ]);
      });

      test('edit ends with Settings and Themes after a separator', () => {
        const items = submenu(adaptMenuModel(buildMenuModel(tEn), platform, tEn), 'edit').items;
        expect(items.slice(-3)).toEqual([
          { kind: 'separator' },
          { kind: 'item', commandId: 'app.settings' },
          { kind: 'item', commandId: 'app.themes' },
        ]);
      });

      test('file ends with the quit entry after a separator', () => {
        const items = submenu(adaptMenuModel(buildMenuModel(tEn), platform, tEn), 'file').items;
        const quit: MenuNode =
          platform === 'linux' ? { kind: 'item', commandId: 'app.quit' } : { kind: 'predefined', item: 'quit' };
        expect(items.slice(-2)).toEqual([{ kind: 'separator' }, quit]);
        if (platform === 'linux') expect(items).not.toContainEqual({ kind: 'predefined', item: 'quit' });
      });

      test('help submenu holds about and check for updates, a separator, then the help items', () => {
        const out = adaptMenuModel(buildMenuModel(tEn), platform, tEn);
        expect(out.filter((n) => n.kind === 'submenu' && n.id === 'help').length).toBe(1);
        const help = submenu(out, 'help');
        expect(help.label).toBe('Help');
        expect(help.role).toBe('help');
        expect(help.items).toEqual([
          { kind: 'predefined', item: 'about' },
          { kind: 'item', commandId: 'app.checkUpdates' },
          { kind: 'separator' },
          ...HELP_ITEMS,
        ]);
      });

      test('creates a help submenu with about and check for updates when the model has none', () => {
        const model = buildMenuModel(tEn).filter((n) => !(n.kind === 'submenu' && n.id === 'help'));
        expect(submenu(adaptMenuModel(model, platform, tEn), 'help').items).toEqual([
          { kind: 'predefined', item: 'about' },
          { kind: 'item', commandId: 'app.checkUpdates' },
        ]);
      });

      test('drops services, hide, hideOthers and showAll', () => {
        const dropped = new Set(['services', 'hide', 'hideOthers', 'showAll']);
        let found = false;
        walk(adaptMenuModel(buildMenuModel(tEn), platform, tEn), (n) => {
          if (n.kind === 'predefined' && dropped.has(n.item)) found = true;
        });
        expect(found).toBe(false);
      });

      test('keeps every command exactly once', () => {
        const ids = itemIds(adaptMenuModel(buildMenuModel(tEn), platform, tEn));
        for (const cmd of COMMANDS) {
          const expected = cmd.id === 'app.quit' && platform !== 'linux' ? 0 : 1;
          expect(ids.filter((id) => id === cmd.id).length).toBe(expected);
        }
      });

      test('keeps the nested Go to Tab submenu inside View', () => {
        const view = submenu(adaptMenuModel(buildMenuModel(tEn), platform, tEn), 'view');
        const neutral = submenu(buildMenuModel(tEn), 'view');
        expect(view.items.slice(0, -1)).toEqual(neutral.items.slice(0, -1));
      });

      test('does not mutate its input', () => {
        const model = buildMenuModel(tEn);
        const snapshot = structuredClone(model);
        adaptMenuModel(model, platform, tEn);
        expect(model).toEqual(snapshot);
      });

      test('merges into an existing help submenu instead of creating a second', () => {
        const model: MenuNode[] = [
          ...buildMenuModel(tEn).filter((n) => !(n.kind === 'submenu' && n.id === 'help')),
          {
            kind: 'submenu',
            id: 'help',
            label: 'Help',
            role: 'help',
            items: [{ kind: 'item', commandId: 'help.docs' }],
          },
        ];
        const snapshot = structuredClone(model);
        const out = adaptMenuModel(model, platform, tEn);
        expect(model).toEqual(snapshot);
        expect(out.filter((n) => n.kind === 'submenu' && n.id === 'help').length).toBe(1);
        expect(submenu(out, 'help').items).toEqual([
          { kind: 'predefined', item: 'about' },
          { kind: 'item', commandId: 'app.checkUpdates' },
          { kind: 'separator' },
          { kind: 'item', commandId: 'help.docs' },
        ]);
      });
    });
  }
});
