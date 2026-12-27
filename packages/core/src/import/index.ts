import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type {
  ImportDragEvent,
  ImportFileInfo,
  ImportOptions,
  ImportParseResult,
  ImportRow,
} from '@db/shared';

/** Resolves to `null` when the user cancels the dialog. */
export function importPickFile(title: string): Promise<ImportFileInfo | null> {
  return invoke('import_pick_file', { title });
}

export function importParse(id: string, options: ImportOptions): Promise<ImportParseResult> {
  return invoke('import_parse', { id, options });
}

/** Returns at most 1,000 rows, whatever the `limit`: Rust cuts a longer page without an error. */
export function importRows(id: string, offset: number, limit: number): Promise<ImportRow[]> {
  return invoke('import_rows', { id, offset, limit });
}

export function importRelease(id: string): Promise<void> {
  return invoke('import_release', { id });
}

export async function onImportDrag(handler: (event: ImportDragEvent) => void): Promise<() => void> {
  // `listen` throws outside Tauri, e.g. in the browser preview.
  if (typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) return () => {};
  return listen<ImportDragEvent>('import-drag', (event) => handler(event.payload));
}
