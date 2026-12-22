import type { PlatformSection } from '@db/shared';
import { useI18n } from '../../i18n';
import { metricValue } from '../../lib/platformOverview';
import { List, Metrics, Note, Row, useCount } from './parts';
import { SkeletonRows } from './Skeleton';

export function VaultCard({ section }: { section?: PlatformSection }) {
  const { t } = useI18n();
  const count = useCount(section);
  if (section && metricValue(section, 'unreadable') === 1) return <Note>{t('platform.vault.unreadable')}</Note>;
  return (
    <>
      <Metrics items={[{ label: t('platform.vault.secrets'), value: count('secrets') }]} />
      <Note>{t('platform.vault.namesOnly')}</Note>
      {!section ? (
        <SkeletonRows count={2} detail={false} />
      ) : (
        section.items.length > 0 && (
          <List
            items={section.items.map((item, position) => ({ name: item.name, position }))}
            total={metricValue(section, 'secrets')}
            label={t('platform.vault.secrets')}
          >
            {({ name, position }) => <Row key={position} name={name || t('platform.vault.unnamed')} />}
          </List>
        )
      )}
    </>
  );
}
