import type { PlatformSection } from '@db/shared';
import { useI18n } from '../../i18n';
import { apiView, formatDuration } from '../../lib/platformCards';
import { Empty, List, Note, Row, Subheading } from './parts';
import { SkeletonRows } from './Skeleton';

export function ApiCard({ section }: { section?: PlatformSection }) {
  const { t, format } = useI18n();
  const heading = t('platform.api.timeouts');
  if (!section) {
    return (
      <>
        <Subheading>{heading}</Subheading>
        <SkeletonRows count={3} />
      </>
    );
  }
  const { roles, schemas } = apiView(section);
  const limit = (ms: number | undefined) =>
    ms === undefined
      ? t('platform.api.notSet')
      : ms === 0
        ? t('platform.api.noLimit')
        : formatDuration(ms, format);
  return (
    <>
      <Subheading>{heading}</Subheading>
      {roles.length === 0 ? (
        <Empty>{t('platform.api.noRoles')}</Empty>
      ) : (
        <List items={roles} label={heading}>
          {({ name, limitMs, inherited }) => (
            <Row
              key={name}
              name={name}
              detail={inherited && limitMs !== undefined && t('platform.api.inherited', { role: 'authenticator' })}
              action={<span className="shrink-0 text-foreground select-text">{limit(limitMs)}</span>}
            />
          )}
        </List>
      )}
      <Subheading>{t('platform.api.schemas')}</Subheading>
      {schemas ? (
        <p className="text-foreground break-words select-text">{format.list(schemas)}</p>
      ) : (
        <Note>{t('platform.api.schemasElsewhere')}</Note>
      )}
    </>
  );
}
