import type { PlatformSection } from '@db/shared';
import { useI18n } from '../../i18n';
import { formatIndexSize } from '../../lib/indexInsights';
import { projectView } from '../../lib/platformCards';
import { Facts, Metrics } from './parts';
import { SkeletonBar } from './Skeleton';

export interface ProjectAddress {
  ref?: string;
  region?: string;
}

export function ProjectCard({ section, address }: { section?: PlatformSection; address: ProjectAddress }) {
  const { t, format } = useI18n();
  const view = section && projectView(section);
  const { maxConnections, migration } = view ?? {};
  const loading = <SkeletonBar line="h-4" bar="h-3 w-24" />;
  const exactly = (date: Date) => format.date(date, { dateStyle: 'medium', timeStyle: 'short' });

  const connections = () => {
    if (view?.connections === undefined) return '—';
    return t('platform.project.connectionCount', {
      used: format.number(view.connections),
      max: maxConnections === undefined ? '—' : format.number(maxConnections),
    });
  };
  const facts = [
    { label: t('platform.project.ref'), value: address.ref },
    { label: t('platform.project.region'), value: address.region },
    { label: t('platform.project.version'), value: view ? view.version : loading },
    {
      label: t('platform.project.started'),
      value: view ? view.startedAt && format.relative(view.startedAt) : loading,
      title: view?.startedAt && exactly(view.startedAt),
    },
    {
      label: t('platform.project.migration'),
      value: view
        ? migration && [migration.title ?? migration.version, migration.at && format.relative(migration.at)].filter(Boolean).join(' • ')
        : loading,
      title: migration?.version,
    },
  ];

  return (
    <>
      <Metrics
        items={[
          {
            label: t('platform.project.size'),
            value: view && (view.bytes === undefined ? '—' : formatIndexSize(view.bytes, format)),
          },
          {
            label: t('platform.project.connections'),
            value: view && connections(),
            warning: view?.nearConnectionLimit ? t('platform.project.nearLimit') : undefined,
            note: view && view.connections === undefined ? t('platform.project.hiddenConnections') : undefined,
          },
          {
            label: view?.statsResetAt
              ? t('platform.project.cacheSince', { when: format.relative(view.statsResetAt) })
              : t('platform.project.cache'),
            value:
              view &&
              (view.cacheHitRatio === undefined
                ? '—'
                : // Rounded down, so that 100% means every block.
                  format.number(Math.floor(view.cacheHitRatio * 1000) / 1000, {
                    style: 'percent',
                    maximumFractionDigits: 1,
                  })),
            warning: view?.cacheHitLow ? t('platform.project.lowCache') : undefined,
          },
        ]}
      />
      <Facts items={facts.filter((fact) => fact.value !== undefined)} />
    </>
  );
}
