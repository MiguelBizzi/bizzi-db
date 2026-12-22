import type { PlatformOverview } from '@db/shared';
import { useI18n } from '../../i18n';
import { publicationStep, type AccessStep } from '../../lib/accessChanges';
import { REALTIME_PUBLICATION, realtimeView, type PublishedRow } from '../../lib/platformOverview';
import type { StagedSchemaChange } from '../../lib/schemaQueue';
import type { DatabaseDialect, TableSchema } from '../../types';
import { Select } from '../ui/Select';
import { ACTION, Empty, List, PENDING, Row, Subheading } from './parts';
import { SkeletonRows } from './Skeleton';

interface RealtimeCardProps {
  overview?: PlatformOverview;
  tables: TableSchema[];
  dialect: DatabaseDialect;
  stagedChanges: StagedSchemaChange[];
  disabled: boolean;
  run: (step: AccessStep) => void;
}

export function RealtimeCard({ overview, tables, dialect, stagedChanges, disabled, run }: RealtimeCardProps) {
  const { t } = useI18n();
  const view = overview && realtimeView(tables, overview, stagedChanges);
  if (view?.missing) {
    return <Empty>{t('platform.realtime.noPublication', { publication: REALTIME_PUBLICATION })}</Empty>;
  }
  if (view?.allTables) return <Empty>{t('platform.realtime.everyTable')}</Empty>;
  const addable = view?.addable ?? [];

  const action = (row: PublishedRow) => {
    if (!row.removable && !row.staged) return undefined;
    return (
      <button
        type="button"
        className={ACTION}
        disabled={disabled}
        aria-label={row.staged ? undefined : t('platform.realtime.removeLabel', { name: row.name })}
        onClick={() =>
          run(
            publicationStep(
              row.target,
              REALTIME_PUBLICATION,
              row.staged ? row.published : false,
              row.published,
              dialect,
              t,
            ),
          )
        }
      >
        {row.staged ? t('platform.undo') : t('platform.realtime.remove')}
      </button>
    );
  };

  return (
    <>
      <Subheading>{t('platform.realtime.published')}</Subheading>
      {!view ? (
        <SkeletonRows count={2} detail={false} />
      ) : view.rows.length === 0 ? (
        <Empty>{t('platform.realtime.empty')}</Empty>
      ) : (
        // A staged change must not hide behind "Show all".
        <List items={[...view.rows].sort((a, b) => Number(!a.staged) - Number(!b.staged))} label={t('platform.realtime.published')}>
          {(row) => (
            <Row
              key={`${row.schema}.${row.name}`}
              name={`${row.schema}.${row.name}`}
              detail={row.removable ? undefined : t('platform.realtime.inherited')}
              badge={
                row.staged && (
                  <span className={PENDING}>
                    {t(row.staged === 'add' ? 'platform.stagedAdd' : 'platform.stagedRemove')}
                  </span>
                )
              }
              action={action(row)}
            />
          )}
        </List>
      )}
      <Select
        value=""
        searchable
        disabled={disabled || addable.length === 0}
        placeholder={t('platform.realtime.add')}
        aria-label={t('platform.realtime.add')}
        options={addable.map((table) => ({ value: table.id, label: `${table.schema}.${table.name}` }))}
        onChange={(id) => {
          const table = addable.find((entry) => entry.id === id);
          if (table) run(publicationStep(table, REALTIME_PUBLICATION, true, false, dialect, t));
        }}
      />
    </>
  );
}
