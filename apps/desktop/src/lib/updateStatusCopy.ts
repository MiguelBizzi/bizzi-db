import type { T } from '../i18n';
import { downloadPercent, type AppUpdateStatus } from './appUpdate';

export function updateStatusCopy(status: AppUpdateStatus, t: T): string {
  switch (status.phase) {
    case 'idle':
      return t('settings.updates.idle');
    case 'checking':
      return t('settings.updates.checking');
    case 'upToDate':
      return t('settings.updates.upToDate');
    case 'available':
      return t('settings.updates.available', { version: status.version });
    case 'ready':
      return t('settings.updates.ready', { version: status.version });
    case 'downloading': {
      const percent = downloadPercent(status.received, status.total);
      return percent == null
        ? t('settings.updates.downloading')
        : t('settings.updates.downloadingPercent', { percent: String(percent) });
    }
    case 'installing':
      return t('settings.updates.installing');
    case 'error':
      return t('settings.updates.failure', {
        reason: t(
          status.stage === 'check'
            ? 'settings.updates.checkFailed'
            : status.stage === 'download'
              ? 'settings.updates.downloadFailed'
              : 'settings.updates.installFailed',
        ),
        message: status.message,
      });
  }
}
