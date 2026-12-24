import type { Environment } from '@db/shared';
import { useI18n } from '../../i18n';
import { environmentBadge } from '../../lib/environmentBadge';

export function EnvironmentBadge({ environment, compact }: { environment: Environment; compact?: boolean }) {
  const { t } = useI18n();
  const { label, className } = environmentBadge(environment);

  return (
    <span
      className={`shrink-0 text-[0.625rem] ${compact ? 'px-1.5' : 'px-2'} py-0.5 rounded-full font-bold uppercase tracking-wider border font-label ${className}`}
    >
      {environment === 'production' ? (
        <>
          <span aria-hidden="true">{label}</span>
          <span className="sr-only">{t('connection.environments.production')}</span>
        </>
      ) : (
        label
      )}
    </span>
  );
}
