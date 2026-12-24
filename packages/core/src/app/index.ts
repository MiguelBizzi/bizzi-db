import { invoke } from '@tauri-apps/api/core';

export type UpdateChannel = { selfUpdate: boolean; target: string | null };

export function appUpdateChannel(): Promise<UpdateChannel> {
  return invoke('app_update_channel');
}

export function logClientError(source: string, details: string): Promise<void> {
  return invoke('log_client_error', { source, details });
}

/** Shows the window the first time it is called in a launch. Later calls do nothing. */
export function showMainWindow(): Promise<void> {
  return invoke('main_window_show');
}
