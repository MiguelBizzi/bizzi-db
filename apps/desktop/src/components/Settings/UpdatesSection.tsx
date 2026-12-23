import { useI18n } from '../../i18n';
import { canRestartToUpdate, canStartUpdateCheck, type AppUpdateStatus } from '../../lib/appUpdate';
import { updateStatusCopy } from '../../lib/updateStatusCopy';
import { SettingsRow } from './SettingsRow';

interface UpdatesSectionProps {
  appVersion: string;
  updateStatus: AppUpdateStatus;
  onCheckForUpdates: () => Promise<void> | void;
  onRestartToUpdate: () => Promise<void> | void;
}

const BUTTON = 'pressable h-8 px-3 rounded-lg border border-border text-xs font-medium font-label disabled:opacity-50';

export function UpdatesSection({
  appVersion,
  updateStatus,
  onCheckForUpdates,
  onRestartToUpdate,
}: UpdatesSectionProps) {
  const { t } = useI18n();
  const notes = 'notes' in updateStatus ? updateStatus.notes : '';

  return (
    <SettingsRow
      label={t('settings.updates.version', { version: appVersion })}
      description={
        <p role="status" className={updateStatus.phase === 'error' ? 'break-words text-amber-200' : undefined}>
          {updateStatusCopy(updateStatus, t)}
        </p>
      }
      control={
        canRestartToUpdate(updateStatus) ? (
          <button
            type="button"
            onClick={() => {
              void onRestartToUpdate();
            }}
            className={`${BUTTON} bg-primary text-primary-foreground hover:opacity-90`}
          >
            {t('settings.updates.restart')}
          </button>
        ) : (
          <button
            type="button"
            disabled={!canStartUpdateCheck(updateStatus)}
            onClick={() => {
              void onCheckForUpdates();
            }}
            className={`${BUTTON} bg-background text-foreground hover:bg-accent`}
          >
            {updateStatus.phase === 'error' ? t('settings.updates.retry') : t('settings.updates.check')}
          </button>
        )
      }
    >
      {notes && <p className="max-w-md text-xs leading-relaxed text-muted-foreground whitespace-pre-wrap">{notes}</p>}
    </SettingsRow>
  );
}
