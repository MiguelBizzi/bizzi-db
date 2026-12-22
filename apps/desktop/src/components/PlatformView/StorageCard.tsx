import type { PlatformSection } from '@db/shared';
import { useI18n } from '../../i18n';
import { formatIndexSize } from '../../lib/indexInsights';
import { metricDate, type CountedSection } from '../../lib/platformCards';
import { bucketFilter, bucketsOf, findTable, metricValue, type Bucket } from '../../lib/platformOverview';
import type { FilterClause, TableSchema } from '../../types';
import { CountNotice } from './CountNotice';
import { ACTION, Badge, Empty, List, Metrics, Row, Subheading, useCount } from './parts';
import { SkeletonRows } from './Skeleton';

interface StorageCardProps extends CountedSection {
  section?: PlatformSection;
  tables: TableSchema[];
  onOpenTable: (table: TableSchema, filter?: FilterClause) => void;
}

export function StorageCard({ section, state, error, tables, onOpenTable }: StorageCardProps) {
  const { t, format } = useI18n();
  const count = useCount(section);
  const counted = state === 'counting' ? undefined : section;
  const countFiles = useCount(counted);
  const buckets = section && bucketsOf(section);
  const objects = findTable(tables, 'storage', 'objects');

  const size = () => {
    if (!counted) return undefined;
    const bytes = metricValue(counted, 'totalBytes');
    return bytes === undefined ? '—' : formatIndexSize(bytes, format);
  };
  const lastUpload = () => {
    if (!counted) return undefined;
    const date = metricDate(counted, 'lastUploadAt');
    return date ? format.relative(date) : '—';
  };
  const details = (bucket: Bucket) =>
    [
      bucket.objects !== undefined &&
        t('platform.storage.objectCount', { count: bucket.objects, amount: format.number(bucket.objects) }),
      bucket.bytes !== undefined && formatIndexSize(bucket.bytes, format),
      bucket.lastUploadAt &&
        t('platform.storage.bucketUpload', { when: format.relative(new Date(bucket.lastUploadAt)) }),
      bucket.sizeLimit === null && t('platform.storage.noSizeLimit'),
      typeof bucket.sizeLimit === 'number' &&
        t('platform.storage.sizeLimit', { size: formatIndexSize(bucket.sizeLimit, format) }),
      bucket.mimeTypes === null && t('platform.storage.anyType'),
      bucket.mimeTypes === '' && t('platform.storage.noTypes'),
      bucket.mimeTypes && t('platform.storage.types', { types: bucket.mimeTypes }),
    ]
      .filter(Boolean)
      .join(' • ');

  return (
    <>
      <Metrics
        items={[
          { label: t('platform.storage.buckets'), value: count('buckets') },
          ...(section && metricValue(section, 'publicBuckets') === undefined
            ? []
            : [{ label: t('platform.storage.publicBuckets'), value: count('publicBuckets') }]),
          ...(state === 'tooLarge' || state === 'uncounted'
            ? []
            : [
                { label: t('platform.storage.objects'), value: countFiles('objects') },
                { label: t('platform.storage.size'), value: size() },
                { label: t('platform.storage.lastUpload'), value: lastUpload() },
              ]),
          { label: t('platform.storage.policies'), value: count('policies') },
        ]}
      />
      <CountNotice section={section} state={state} error={error} estimate="objectsEstimate" what="files" />
      {!buckets ? (
        <SkeletonRows count={2} />
      ) : buckets.length === 0 ? (
        <Empty>{t('platform.storage.empty')}</Empty>
      ) : (
        <>
          <Subheading>{t('platform.storage.bucketList')}</Subheading>
          <List
            items={buckets}
            total={section && metricValue(section, 'buckets')}
            label={t('platform.storage.bucketList')}
          >
            {(bucket) => (
              <Row
                key={bucket.id}
                name={bucket.name}
                badge={
                  bucket.isPublic !== undefined && (
                    <Badge tone={bucket.isPublic ? 'warning' : 'neutral'}>
                      {t(bucket.isPublic ? 'platform.storage.public' : 'platform.storage.private')}
                    </Badge>
                  )
                }
                detail={details(bucket)}
                action={
                  <button
                    type="button"
                    className={ACTION}
                    disabled={!objects}
                    aria-label={t('platform.storage.openLabel', { name: bucket.name })}
                    onClick={() => objects && onOpenTable(objects, bucketFilter(bucket.id, `bucket_${Date.now()}`))}
                  >
                    {t('platform.storage.open')}
                  </button>
                }
              />
            )}
          </List>
        </>
      )}
    </>
  );
}
