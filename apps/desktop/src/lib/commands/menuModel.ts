import type { T } from '../../i18n';

export type PredefinedKind =
  | 'undo'
  | 'redo'
  | 'cut'
  | 'copy'
  | 'paste'
  | 'selectAll'
  | 'about'
  | 'services'
  | 'hide'
  | 'hideOthers'
  | 'showAll'
  | 'quit'
  | 'minimize'
  | 'maximize'
  | 'fullscreen'
  | 'bringAllToFront';

export type MenuNode =
  | { kind: 'item'; commandId: string }
  | { kind: 'separator' }
  | { kind: 'predefined'; item: PredefinedKind }
  | { kind: 'submenu'; id: string; label: string; items: MenuNode[]; role?: 'window' | 'help' };

const item = (commandId: string): MenuNode => ({ kind: 'item', commandId });
const predefined = (kind: PredefinedKind): MenuNode => ({ kind: 'predefined', item: kind });
const separator = (): MenuNode => ({ kind: 'separator' });

/** The neutral (macOS-shaped) menu model. Use `adaptMenuModel` for other platforms. */
export function buildMenuModel(t: T): MenuNode[] {
  return [
    {
      kind: 'submenu',
      id: 'app',
      label: 'Bizzi DB',
      items: [
        predefined('about'),
        item('app.checkUpdates'),
        separator(),
        item('app.settings'),
        item('app.themes'),
        separator(),
        predefined('services'),
        separator(),
        predefined('hide'),
        predefined('hideOthers'),
        predefined('showAll'),
        separator(),
        predefined('quit'),
      ],
    },
    {
      kind: 'submenu',
      id: 'file',
      label: t('menu.file'),
      items: [
        item('file.newQuery'),
        item('file.newConnection'),
        item('file.newTable'),
        item('file.newView'),
        item('file.newFunction'),
        item('file.newIndex'),
        item('file.newPolicy'),
        item('file.newBucket'),
        item('file.newTheme'),
        separator(),
        item('file.saveQuery'),
        item('file.import'),
        item('file.export'),
        separator(),
        item('file.closeTab'),
        item('file.closeOthers'),
        item('file.closeRight'),
        item('file.reopenTab'),
        separator(),
        item('file.closeWindow'),
      ],
    },
    {
      kind: 'submenu',
      id: 'edit',
      label: t('menu.edit'),
      items: [
        predefined('undo'),
        predefined('redo'),
        separator(),
        predefined('cut'),
        predefined('copy'),
        predefined('paste'),
        separator(),
        predefined('selectAll'),
        separator(),
        item('edit.find'),
        item('edit.insertRow'),
        item('edit.insertDocumentJson'),
        item('edit.editDocument'),
        item('edit.copyDocument'),
        item('edit.copyQuery'),
        item('edit.deleteRows'),
        item('edit.chooseReferencedRow'),
        item('edit.openJson'),
        separator(),
        item('edit.toggleComment'),
        item('edit.formatSql'),
      ],
    },
    {
      kind: 'submenu',
      id: 'query',
      label: t('menu.query'),
      items: [
        item('query.run'),
        item('query.runAll'),
        separator(),
        item('query.commit'),
        item('query.discard'),
        item('query.review'),
      ],
    },
    {
      kind: 'submenu',
      id: 'connection',
      label: t('menu.connection'),
      items: [
        item('conn.switch'),
        item('conn.back'),
        item('conn.edit'),
        separator(),
        item('conn.reconnect'),
        item('conn.disconnect'),
        separator(),
        item('conn.refreshSchema'),
        item('conn.refreshTable'),
      ],
    },
    {
      kind: 'submenu',
      id: 'view',
      label: t('menu.view'),
      items: [
        item('view.palette'),
        item('view.toggleSidebar'),
        separator(),
        item('view.erd'),
        item('view.platform'),
        item('view.dashboard'),
        item('view.metrics'),
        item('view.activity'),
        separator(),
        item('view.nextTab'),
        item('view.prevTab'),
        {
          kind: 'submenu',
          id: 'view.goToTab',
          label: t('menu.goToTab'),
          items: [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => item(`view.tab.${n}`)),
        },
        separator(),
        item('view.splitRight'),
        item('view.splitDown'),
        separator(),
        item('view.toggleFieldExpansion'),
        separator(),
        item('view.toggleTheme'),
        item('view.textLarger'),
        item('view.textSmaller'),
        item('view.textReset'),
        item('view.resetAppearance'),
        separator(),
        predefined('fullscreen'),
      ],
    },
    {
      kind: 'submenu',
      id: 'window',
      label: t('menu.window'),
      role: 'window',
      items: [predefined('minimize'), predefined('maximize'), separator(), predefined('bringAllToFront')],
    },
    {
      kind: 'submenu',
      id: 'help',
      label: t('menu.help'),
      role: 'help',
      items: [
        item('help.docs'),
        item('help.whatsNew'),
        item('help.releaseNotes'),
        item('help.reportIssue'),
        separator(),
        item('help.shortcuts'),
      ],
    },
  ];
}
