import { describe, expect, test } from 'bun:test';
import { componentSource, componentSources } from '../componentSources.testing';

// Drawn by App.tsx outside the workspace, so they stay usable over Settings.
const OUTSIDE_WORKSPACE = [
  'CommandPalette.tsx',
  'DocumentView/CollectionActionModal.tsx',
  'Modals/DestructiveWarningModal.tsx',
  'Modals/ShortcutsModal.tsx',
  'Modals/SshHostKeyModal.tsx',
  'Modals/WhatsNewDrawer.tsx',
  'Navbar.tsx',
  'PendingChanges/PendingChangesDrawer.tsx',
  'RoutineView/DropRoutineModal.tsx',
  'SchemaView/ConfirmTableActionModal.tsx',
  'Settings/SettingsPage.tsx',
];

// Drawn in a portal, over Settings: these close when covered instead of ignoring keys.
const CLOSE_WHEN_COVERED = ['TableView/ForeignKeyFloater.tsx', 'ui/ContextMenu.tsx', 'ui/Select.tsx'];

const KEY_LISTENER = /(?:window|document)\.addEventListener\(\s*['"]key/g;

/** Line numbers of key listeners whose effect does not check `covered`. */
function ungatedListeners(code: string): number[] {
  return [...code.matchAll(KEY_LISTENER)]
    .filter(({ index }) => !/\bcovered\) return;/.test(code.slice(code.lastIndexOf('useEffect(', index), index)))
    .map(({ index }) => code.slice(0, index).split('\n').length);
}

describe('window and document key listeners', () => {
  test('in the workspace stand down while Settings covers it', () => {
    const offenders = componentSources()
      .filter(({ file }) => !OUTSIDE_WORKSPACE.includes(file) && !CLOSE_WHEN_COVERED.includes(file))
      .flatMap(({ file, source }) => ungatedListeners(source).map((line) => `${file}:${line}`));
    expect(offenders).toEqual([]);
  });

  test('of portaled menus go away with the menu', () => {
    for (const file of CLOSE_WHEN_COVERED) expect(componentSource(file)).toMatch(/if \(covered\b[^)]*\) (onClose|setOpen)\(/);
  });
});
