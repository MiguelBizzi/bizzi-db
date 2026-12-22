import type { PlatformSection } from '@db/shared';
import { useI18n } from '../../i18n';
import { formatIndexSize } from '../../lib/indexInsights';
import { formatDuration, performanceView } from '../../lib/platformCards';
import { Badge, List, Metrics, Note, Row, Statement, Subheading, Warning } from './parts';
import { SkeletonRows } from './Skeleton';

export function PerformanceCard({ section }: { section?: PlatformSection }) {
  const { t, format } = useI18n();
  const view = section && performanceView(section);
  const number = (value: number | undefined) => (value === undefined ? undefined : format.number(value));
  const metrics = (
    <Metrics
      items={[
        { label: t('platform.performance.longQueries'), value: number(view?.longQueryCount) },
        { label: t('platform.performance.foreignKeys'), value: number(view?.foreignKeyCount) },
        { label: t('platform.performance.unusedIndexes'), value: number(view?.unusedIndexCount) },
      ]}
    />
  );
  if (!view) {
    return (
      <>
        {metrics}
        <SkeletonRows count={4} />
      </>
    );
  }
  const since = view.statsResetAt
    ? t('platform.performance.since', { when: format.relative(view.statsResetAt) })
    : t('platform.performance.sinceStart');
  const title = {
    long: t('platform.performance.longQueries'),
    statements: t('platform.performance.statements'),
    foreignKeys: t('platform.performance.foreignKeys'),
    unused: t('platform.performance.unusedIndexes'),
    largest: t('platform.performance.largest'),
  };
  return (
    <>
      {metrics}
      {view.ownActivityOnly && <Warning>{t('platform.performance.ownActivityOnly')}</Warning>}
      {view.tablesSkipped > 0 && (
        <Warning>
          {t('platform.performance.tablesSkipped', {
            count: view.tablesSkipped,
            amount: format.number(view.tablesSkipped),
          })}
        </Warning>
      )}
      {view.longQueries.length > 0 && (
        <>
          <Subheading>{title.long}</Subheading>
          <List items={view.longQueries} total={view.longQueryCount} label={title.long}>
            {(query) => (
              <Row
                key={query.pid}
                name={<Statement text={query.text} cut={query.truncated} />}
                detail={[
                  t('platform.performance.runningFor', { duration: formatDuration(query.seconds * 1000, format) }),
                  query.user,
                  query.application,
                  t('platform.performance.pid', { pid: String(query.pid) }),
                ]
                  .filter(Boolean)
                  .join(' • ')}
              />
            )}
          </List>
        </>
      )}
      {view.foreignKeys.length > 0 && (
        <>
          <Subheading>{title.foreignKeys}</Subheading>
          <Note>{t('platform.performance.foreignKeysNote')}</Note>
          <List items={view.foreignKeys} total={view.foreignKeyCount} label={title.foreignKeys}>
            {(key) => (
              <Row
                key={`${key.schema}.${key.name}.${key.constraint}`}
                name={`${key.schema}.${key.name} (${key.columns.join(', ')})`}
                detail={t('platform.performance.references', { constraint: key.constraint, table: key.target })}
              />
            )}
          </List>
        </>
      )}
      <Subheading>{title.statements}</Subheading>
      {!view.statementsTracked ? (
        <Note>
          {t(view.statementsInstalled ? 'platform.performance.notReadable' : 'platform.performance.notTracked')}
        </Note>
      ) : (
        <>
          <Note>
            {view.statementsResetAt
              ? t('platform.performance.since', { when: format.relative(view.statementsResetAt) })
              : t('platform.performance.sinceStart')}
          </Note>
          {view.statements.length > 0 && (
            <List items={view.statements} label={title.statements}>
              {(statement) => (
                <Row
                  key={`${statement.id}.${statement.totalMs}`}
                  name={<Statement text={statement.text} cut={statement.truncated} />}
                  detail={[
                    t('platform.performance.totalTime', { duration: formatDuration(statement.totalMs, format) }),
                    statement.share !== undefined &&
                      t('platform.performance.share', {
                        percent: format.number(statement.share, { style: 'percent', maximumFractionDigits: 1 }),
                      }),
                    t('platform.performance.calls', {
                      count: statement.calls,
                      amount: format.number(statement.calls),
                    }),
                    t('platform.performance.average', { duration: formatDuration(statement.meanMs, format) }),
                  ]
                    .filter(Boolean)
                    .join(' • ')}
                />
              )}
            </List>
          )}
        </>
      )}
      {view.unusedIndexes.length > 0 && (
        <>
          <Subheading count={formatIndexSize(view.unusedIndexBytes, format)}>{title.unused}</Subheading>
          <Note>
            {since} {t('platform.performance.replicaNote')}
          </Note>
          <List items={view.unusedIndexes} total={view.unusedIndexCount} label={title.unused}>
            {(index) => (
              <Row
                key={`${index.schema}.${index.name}`}
                name={`${index.schema}.${index.name}`}
                badge={index.servesForeignKey && <Badge>{t('platform.performance.servesForeignKey')}</Badge>}
                detail={`${index.table} • ${formatIndexSize(index.bytes, format)}`}
              />
            )}
          </List>
        </>
      )}
      {view.largest.length > 0 && (
        <>
          <Subheading>{title.largest}</Subheading>
          <List items={view.largest} label={title.largest}>
            {(table) => (
              <Row
                key={`${table.schema}.${table.name}`}
                name={`${table.schema}.${table.name}`}
                detail={[
                  table.rowsEstimate !== undefined &&
                    t('platform.performance.rowsEstimate', {
                      count: table.rowsEstimate,
                      amount: format.number(table.rowsEstimate),
                    }),
                  t('platform.performance.indexSize', { size: formatIndexSize(table.indexBytes, format) }),
                ]
                  .filter(Boolean)
                  .join(' • ')}
                action={
                  <span className="shrink-0 text-foreground select-text">{formatIndexSize(table.bytes, format)}</span>
                }
              />
            )}
          </List>
        </>
      )}
    </>
  );
}
