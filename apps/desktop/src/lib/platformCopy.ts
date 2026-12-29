import { tEn, type T } from '../i18n';
import type { Platform } from './commands/accelerator';

export function secretStoreName(platform: Platform, t: T = tEn): string {
  return t(`settings.keychain.stores.${platform}.short`);
}
