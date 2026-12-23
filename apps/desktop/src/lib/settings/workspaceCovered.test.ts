import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const COMPONENTS = join(import.meta.dir, '..', '..', 'components');

// Drawn by App.tsx outside the workspace, so they stay usable over Settings.
const OUTSIDE_WORKSPACE = [
  'CommandPalette.tsx',
  'DocumentView/CollectionActionModal.tsx',
  'Modals/ShortcutsModal.tsx',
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

const source = (file: string) => readFileSync(join(COMPONENTS, file), 'utf8');

/** Line numbers of key listeners whose effect does not check `covered`. */
function ungatedListeners(code: string): number[] {
  return [...code.matchAll(KEY_LISTENER)]
    .filter(({ index }) => !/\bcovered\) return;/.test(code.slice(code.lastIndexOf('useEffect(', index), index)))
    .map(({ index }) => code.slice(0, index).split('\n').length);
}

describe('window and document key listeners', () => {
  test('in the workspace stand down while Settings covers it', () => {
    const offenders = readdirSync(COMPONENTS, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.tsx'))
      .filter((file) => !OUTSIDE_WORKSPACE.includes(file) && !CLOSE_WHEN_COVERED.includes(file))
      .flatMap((file) => ungatedListeners(source(file)).map((line) => `${file}:${line}`));
    expect(offenders).toEqual([]);
  });

  test('of portaled menus go away with the menu', () => {
    for (const file of CLOSE_WHEN_COVERED) expect(source(file)).toMatch(/if \(covered\b[^)]*\) (onClose|setOpen)\(/);
  });
});
