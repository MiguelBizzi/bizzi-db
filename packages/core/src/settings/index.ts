import { invoke } from '@tauri-apps/api/core';
import type { AppSettings, SystemFont } from '@db/shared';

export function settingsGet(): Promise<AppSettings> {
  return invoke('settings_get');
}

export function settingsSave(settings: AppSettings): Promise<AppSettings> {
  return invoke('settings_save', { settings });
}

export function keychainAvailable(): Promise<boolean> {
  return invoke('keychain_available');
}

export function sshPickPrivateKey(title: string): Promise<string | null> {
  return invoke('ssh_pick_private_key', { title });
}

export function systemFontsList(): Promise<SystemFont[]> {
  return invoke('system_fonts_list');
}
