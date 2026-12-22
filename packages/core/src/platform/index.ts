import { invoke } from '@tauri-apps/api/core';
import type { PlatformOverview } from '@db/shared';

export function platformOverview(connectionId: string): Promise<PlatformOverview> {
  return invoke('platform_overview', { connectionId });
}
