import { useI18n } from '../../i18n';

export function TableLoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { t } = useI18n();
  return (
    <div
      role="alert"
      className="m-3 p-3 rounded-lg border border-destructive/30 bg-destructive/10 text-destructive text-xs space-y-2"
    >
      <p className="font-semibold">{t('app.tableLoad.failed')}</p>
      <p className="font-label select-text">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="px-2 py-1 rounded border border-destructive/30 hover:bg-destructive/10"
      >
        {t('app.tableLoad.retry')}
      </button>
    </div>
  );
}
