import { useSyncExternalStore } from 'react';
import { detectPreferredPlatform, type DownloadPlatformId } from './site';

const subscribe = () => () => {};
const fromBrowser = () => detectPreferredPlatform(navigator.userAgent);
// Must match the prerendered HTML; React switches to the browser's platform right after hydration.
const fromServer = (): DownloadPlatformId => 'macos';

export function usePreferredPlatform(): DownloadPlatformId {
  return useSyncExternalStore(subscribe, fromBrowser, fromServer);
}
