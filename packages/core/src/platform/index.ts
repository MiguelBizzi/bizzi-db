import { invoke } from '@tauri-apps/api/core';
import type { PlatformGroup, PlatformOverview } from '@db/shared';

export function platformOverview(connectionId: string, group: PlatformGroup): Promise<PlatformOverview> {
  return invoke('platform_overview', { connectionId, group });
}
