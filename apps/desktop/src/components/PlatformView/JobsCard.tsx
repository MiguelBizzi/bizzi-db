import type { PlatformSection } from '@db/shared';
import { useI18n } from '../../i18n';
import { jobsView } from '../../lib/platformCards';
import { jobKey, jobStep, stagedFirst } from '../../lib/platformChanges';
import { metricValue } from '../../lib/platformOverview';
import { ChangeButton, PendingBadge, StagedDetail, stagedWith, type Changes } from './changes';
import { Badge, Empty, List, Metrics, Note, Row, useCount, type Tone } from './parts';
import { SkeletonRows } from './Skeleton';

const STATUS_TONE: Record<string, Tone> = { succeeded: 'good', failed: 'danger' };

export function JobsCard({ section, changes }: { section?: PlatformSection; changes: Changes }) {
  const { t, format } = useI18n();
  const count = useCount(section);
  if (section && metricValue(section, 'unreadable') === 1) return <Note>{t('platform.jobs.unreadable')}</Note>;
  const view = section && jobsView(section);
  const stagedFor = ({ id }: { id: string }) => stagedWith(changes, jobKey(id));
  return (
    <>
      <Metrics
        items={[
          { label: t('platform.jobs.total'), value: count('jobs') },
          { label: t('platform.jobs.active'), value: count('active') },
          { label: t('platform.jobs.failing'), value: view && format.number(view.failed) },
        ]}
      />
      {!view ? (
        <SkeletonRows count={2} />
      ) : view.jobs.length === 0 ? (
        <Empty>{t('platform.jobs.empty')}</Empty>
      ) : (
        <List
          items={stagedFirst(view.jobs, (job) => Boolean(stagedFor(job)))}
          total={section && metricValue(section, 'jobs')}
          label={t('platform.jobs.title')}
        >
          {(job) => (
            <Row
              key={job.id}
              name={job.name ?? t('platform.jobs.unnamed', { id: job.id })}
              badge={
                <>
                  {!job.active && <Badge>{t('platform.jobs.paused')}</Badge>}
                  {job.status && <Badge tone={STATUS_TONE[job.status]}>{job.status}</Badge>}
                  {stagedFor(job) && <PendingBadge />}
                </>
              }
              detail={
                <>
                  <span className="font-mono">
                  {[
                    job.schedule,
                    job.lastRunAt
                      ? t('platform.jobs.lastRun', { when: format.relative(job.lastRunAt) })
                      : !job.status && t(`platform.jobs.withoutRun.${view.withoutRun}`),
                  ]
                    .filter(Boolean)
                    .join(' • ')}
                  </span>
                  {job.message && <span className="block text-destructive">{job.message}</span>}
                  <StagedDetail changes={[stagedFor(job)]} />
                </>
              }
              action={
                <ChangeButton
                  changes={changes}
                  staged={stagedFor(job)}
                  label={t(job.active ? 'platform.fix.pause' : 'platform.fix.resume')}
                  name={t(job.active ? 'platform.fix.pauseLabel' : 'platform.fix.resumeLabel', {
                    name: job.name ?? job.id,
                  })}
                  onClick={() => changes.run(jobStep(job, changes.context))}
                />
              }
            />
          )}
        </List>
      )}
    </>
  );
}
