import { invoke } from '@tauri-apps/api/core';
import type { PlatformGroup, PlatformOverview, PlatformSection } from '@db/shared';

export function platformOverview(connectionId: string, group: PlatformGroup): Promise<PlatformOverview> {
  return invoke('platform_overview', { connectionId, group });
}

export function platformUsers(connectionId: string, term: string): Promise<PlatformSection> {
  return invoke('platform_users', { connectionId, term });
}
