import { useState } from 'react';
import { useI18n } from '../../i18n';
import { platformDdlFor } from '../../lib/ddl/registry';
import { invokeErrorMessage } from '../../lib/invokeError';
import { stopOutcome } from '../../lib/platformChanges';
import { toast } from '../../lib/toast';
import type { DatabaseDialect } from '../../types';
import { ChangeDialog } from './ChangeDialog';

export interface RunningQuery {
  pid: number;
  startedAt: string;
  text?: string;
}

export function StopQueryDialog({
  query,
  dialect,
  disabled,
  onExecute,
  onStopped,
  onClose,
}: {
  query: RunningQuery;
  dialect: DatabaseDialect;
  disabled: boolean;
  onExecute: (sql: string) => Promise<{ rows: Record<string, unknown>[]; error?: string }>;
  /** The list of running queries is out of date. */
  onStopped: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState<string>();
  const sql = platformDdlFor(dialect)?.cancelQuery(query.pid, query.startedAt) ?? '';

  const stop = async () => {
    setStopping(true);
    setError(undefined);
    try {
      const result = await onExecute(sql);
      const outcome = result.error === undefined && stopOutcome(result.rows);
      if (!outcome || outcome === 'refused') {
        setError(result.error ?? t('platform.stop.refused'));
        return;
      }
      if (outcome === 'done') toast.success(t('platform.stop.done'));
      else toast(t('platform.stop.gone'), 'default');
      onStopped();
      onClose();
    } catch (cause) {
      setError(invokeErrorMessage(cause, t('platform.stop.refused'), t));
    } finally {
      setStopping(false);
    }
  };

  return (
    <ChangeDialog
      title={t('platform.stop.title')}
      sql={sql}
      submitLabel={t(stopping ? 'platform.stop.stopping' : 'platform.stop.confirm')}
      danger
      disabled={disabled || stopping}
      error={error}
      onSubmit={() => void stop()}
      onClose={onClose}
    >
      {query.text && (
        <code className="block text-data max-h-24 overflow-y-auto whitespace-pre-wrap break-words text-foreground select-text">
          {query.text}
        </code>
      )}
      <p className="text-foreground">{t('platform.stop.intro')}</p>
    </ChangeDialog>
  );
}
