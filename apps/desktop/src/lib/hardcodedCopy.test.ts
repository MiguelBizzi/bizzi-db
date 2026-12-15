import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { findHardcodedCopy } from '@db/i18n/testing';

const SRC = join(import.meta.dir, '..');

// Paths under apps/desktop/src whose copy is fully localized. Each extraction task appends its own.
const MIGRATED: string[] = [
  'components/Modals/SettingsModal.tsx',
  'components/Modals/ShortcutsModal.tsx',
  'components/CommandPalette.tsx',
  'components/createMenu.tsx',
  'components/routineMenu.tsx',
  'components/tableManagementMenu.tsx',
  'lib/commands',
  'lib/tableActions.ts',
  'lib/routineActions.ts',
  'lib/vocabulary.ts',
  'lib/platformCopy.ts',
  'lib/queryError.ts',
  'lib/format.ts',
  'lib/tableCellActions.ts',
  'lib/indexInsights.ts',
  'lib/invokeError.ts',
  'lib/rustMessages.ts',
  'lib/appUpdate.ts',
  'lib/windowChrome.ts',
  'lib/sqlQuery.ts',
  'lib/editorSearch.ts',
  'lib/connectionForm.ts',
  'lib/connectionFolders.ts',
  'lib/connectionString.ts',
  'lib/sqlDiagnostics.ts',
  'lib/filterExpression.ts',
  'lib/schemaChange.ts',
  'lib/pendingChanges.ts',
  'lib/insertRow.ts',
  'lib/erdExport.ts',
  'lib/document/explorer.ts',
  'lib/document/collectionName.ts',
  'lib/document/collectionAction.ts',
  'lib/document/indexDraft.ts',
  'lib/document/documentApply.ts',
  'components/Navbar.tsx',
  'components/Sidebar.tsx',
  'components/TabsBar.tsx',
  'components/ConnectionPicker.tsx',
  'components/WorkspaceEmptyState.tsx',
  'components/WorkspacePanes.tsx',
  'components/UpdateBanner.tsx',
  'components/ErrorBoundary.tsx',
  'components/WindowControls.tsx',
  'components/WindowsCaptionButtons.tsx',
  'components/LinuxCaptionButtons.tsx',
  'components/ui',
  'components/Modals/ConnectionModal.tsx',
  'components/Modals/WhatsNewDrawer.tsx',
  'components/ActivityLog',
  'components/DataExport',
  'lib/connectionSecurity.ts',
  'lib/whatsNew.ts',
  'components/TableView',
  'components/PendingChanges',
  'components/SqlEditor',
  'components/RoutineView',
  'components/ViewDesigner',
  'components/MetricsView',
  'lib/editorPhrases.ts',
  'components/SchemaView',
  'lib/ddl',
  'lib/schemaQueue.ts',
  'components/DocumentView',
  'lib/document',
];

const SOURCE_FILE = /\.tsx?$/;
const NOT_CHECKED = /\.test\.tsx?$|^lib\/changelog\.data\.ts$/;

function sourceFiles(path: string): string[] {
  if (statSync(path).isFile()) return [path];
  return readdirSync(path).flatMap((name) => sourceFiles(join(path, name)));
}

describe('migrated folders hold no hard-coded copy', () => {
  for (const migrated of MIGRATED) {
    test(migrated, () => {
      const offenders = sourceFiles(join(SRC, migrated))
        .map((file) => relative(SRC, file))
        .filter((file) => SOURCE_FILE.test(file) && !NOT_CHECKED.test(file))
        .flatMap((file) =>
          findHardcodedCopy(readFileSync(join(SRC, file), 'utf8')).map(
            ({ line, text }) => `${file}:${line} ${text}`
          )
        );
      expect(offenders).toEqual([]);
    });
  }
});
