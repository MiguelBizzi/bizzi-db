import rootPackage from '../../../../package.json';
import type { Translator } from '@db/i18n';
import type { WebMessages } from '../i18n';
import { meta } from '../locales/en/meta';

export const PRODUCT_NAME = 'Bizzi DB';
// Build-time fallback. The live release (see useLatestRelease) overrides it once GitHub answers.
export const VERSION: string = rootPackage.version;
export const REPO_URL = 'https://github.com/MiguelBizzi/bizzi-db';
export const LICENSE_URL = `${REPO_URL}/blob/main/LICENSE`;
export const RELEASES_URL = `${REPO_URL}/releases/latest`;
export const ALL_RELEASES_URL = `${REPO_URL}/releases`;
export const LATEST_RELEASE_API =
  'https://api.github.com/repos/MiguelBizzi/bizzi-db/releases/latest';
export const SUPPORT_URL = 'https://buymeacoffee.com/miguelbizzi';

export const SITE_TITLE: string = meta.title;
export const SITE_DESCRIPTION: string = meta.description;

export type DownloadPlatformId = 'macos' | 'windows' | 'linux';

export type DownloadPlatform = {
  id: DownloadPlatformId;
  label: string;
  detail: string;
  href: string;
};

const OS_NAMES: Record<DownloadPlatformId, string> = {
  macos: 'macOS',
  windows: 'Windows',
  linux: 'Linux',
};

export function downloadPlatforms(t: Translator<WebMessages>['t']): DownloadPlatform[] {
  return [
    { id: 'macos', label: OS_NAMES.macos, detail: t('cta.platforms.macos'), href: RELEASES_URL },
    { id: 'windows', label: OS_NAMES.windows, detail: t('cta.platforms.windows'), href: RELEASES_URL },
    { id: 'linux', label: OS_NAMES.linux, detail: t('cta.platforms.linux'), href: RELEASES_URL },
  ];
}

export function detectPreferredPlatform(
  userAgent: string,
): DownloadPlatformId {
  if (/Windows/.test(userAgent)) return 'windows';
  if (/Linux|X11/.test(userAgent) && !/Android/.test(userAgent)) return 'linux';
  return 'macos';
}
