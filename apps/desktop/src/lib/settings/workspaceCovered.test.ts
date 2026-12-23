import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const COMPONENTS = join(import.meta.dir, '..', '..', 'components');

// Drawn by App.tsx outside the workspace, so they stay usable over Settings.
const APP_OVERLAYS = [
  'CommandPalette.tsx',
  'DocumentView/CollectionActionModal.tsx',
  'Modals/ShortcutsModal.tsx',
  'Modals/WhatsNewDrawer.tsx',
  'PendingChanges/PendingChangesDrawer.tsx',
  'RoutineView/DropRoutineModal.tsx',
  'SchemaView/ConfirmTableActionModal.tsx',
  'Settings/SettingsPage.tsx',
];

describe('window key listeners', () => {
  test('in the workspace stand down while Settings covers it', () => {
    const offenders = readdirSync(COMPONENTS, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.tsx') && !APP_OVERLAYS.includes(file))
      .filter((file) => {
        const source = readFileSync(join(COMPONENTS, file), 'utf8');
        return /window\.addEventListener\(\s*['"]keydown/.test(source) && !source.includes('useWorkspaceCovered()');
      });
    expect(offenders).toEqual([]);
  });
});
