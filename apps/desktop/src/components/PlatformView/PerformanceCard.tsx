import type { PlatformSection } from '@db/shared';
import { useI18n } from '../../i18n';
import { formatIndexSize } from '../../lib/indexInsights';
import { formatDuration, performanceView } from '../../lib/platformCards';
import { stagedFirst } from '../../lib/platformChanges';
import { findTable } from '../../lib/platformOverview';
import { indexChangeKey } from '../../lib/schemaQueue';
import type { IndexDefinition, TableSchema } from '../../types';
import { ChangeButton, PendingBadge, StagedDetail, stagedWith, type Changes } from './changes';
import type { RunningQuery } from './StopQueryDialog';
import { ACTION, Badge, List, Metrics, Note, Row, Statement, Subheading, Warning } from './parts';
import { SkeletonRows } from './Skeleton';

interface PerformanceCardProps {
  section?: PlatformSection;
  tables: TableSchema[];
  changes: Changes;
  onNewIndex: (table: TableSchema, columns: string[]) => void;
  onDropIndex: (table: TableSchema, index: IndexDefinition) => void;
  onOpenSql: (sql: string, title: string) => void;
  onStop: (query: RunningQuery) => void;
}

export function PerformanceCard({
  section,
  tables,
  changes,
  onNewIndex,
  onDropIndex,
  onOpenSql,
  onStop,
}: PerformanceCardProps) {
  const { t, format } = useI18n();
  const view = section && performanceView(section);
  const stagedIndex = (index: { schema: string; name: string }) =>
    stagedWith(changes, indexChangeKey(index, index.name));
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
                detail={
                  <span className="font-mono">
                    {[
                      t('platform.performance.runningFor', { duration: formatDuration(query.seconds * 1000, format) }),
                      query.user,
                      query.application,
                      t('platform.performance.pid', { pid: String(query.pid) }),
                    ]
                      .filter(Boolean)
                      .join(' • ')}
                  </span>
                }
                action={
                  <button
                    type="button"
                    className={ACTION}
                    disabled={changes.disabled}
                    aria-label={t('platform.stop.label', { pid: String(query.pid) })}
                    onClick={() => onStop(query)}
                  >
                    {t('platform.stop.button')}
                  </button>
                }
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
            {(key) => {
              const name = `${key.schema}.${key.name} (${key.columns.join(', ')})`;
              const table = findTable(tables, key.schema, key.name);
              return (
                <Row
                  key={`${key.schema}.${key.name}.${key.constraint}`}
                  name={name}
                  detail={
                    <span className="font-mono">
                      {t('platform.performance.references', { constraint: key.constraint, table: key.target })}
                    </span>
                  }
                  action={
                    <button
                      type="button"
                      className={ACTION}
                      disabled={changes.disabled || !table || Boolean(table.managed)}
                      aria-label={t('platform.fix.indexLabel', { name })}
                      onClick={() => table && onNewIndex(table, key.columns)}
                    >
                      {t('platform.fix.index')}
                    </button>
                  }
                />
              );
            }}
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
                  detail={
                    <span className="font-mono">
                    {[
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
                    </span>
                  }
                  action={
                    statement.text !== undefined && (
                      <button
                        type="button"
                        className={ACTION}
                        onClick={() => onOpenSql(statement.text, t('platform.fix.openSqlTitle'))}
                      >
                        {t('platform.fix.openSql')}
                      </button>
                    )
                  }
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
          <List
            items={stagedFirst(view.unusedIndexes, (index) => Boolean(stagedIndex(index)))}
            total={view.unusedIndexCount}
            label={title.unused}
          >
            {(index) => {
              const name = `${index.schema}.${index.name}`;
              const table = findTable(tables, index.schema, index.table);
              const definition = table?.indexes.find((entry) => entry.name === index.name);
              const staged = stagedIndex(index);
              return (
                <Row
                  key={name}
                  name={name}
                  badge={
                    <>
                      {index.servesForeignKey && <Badge>{t('platform.performance.servesForeignKey')}</Badge>}
                      {staged && <PendingBadge />}
                    </>
                  }
                  detail={
                    <>
                      <span className="font-mono">{`${index.table} • ${formatIndexSize(index.bytes, format)}`}</span>
                      <StagedDetail changes={[staged]} />
                    </>
                  }
                  action={
                    table &&
                    definition &&
                    !table.managed && (
                      <ChangeButton
                        changes={changes}
                        staged={staged}
                        label={t('platform.fix.dropIndex')}
                        name={t('platform.fix.dropIndexLabel', { name })}
                        onClick={() => onDropIndex(table, definition)}
                      />
                    )
                  }
                />
              );
            }}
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
                detail={
                  <span className="font-mono">
                  {[
                  table.rowsEstimate !== undefined &&
                    t('platform.performance.rowsEstimate', {
                      count: table.rowsEstimate,
                      amount: format.number(table.rowsEstimate),
                    }),
                  t('platform.performance.indexSize', { size: formatIndexSize(table.indexBytes, format) }),
                ]
                  .filter(Boolean)
                  .join(' • ')}
                  </span>
                }
                action={
                  <span className="shrink-0 font-mono text-foreground select-text">{formatIndexSize(table.bytes, format)}</span>
                }
              />
            )}
          </List>
        </>
      )}
    </>
  );
}
