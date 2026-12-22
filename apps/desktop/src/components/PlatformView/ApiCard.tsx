import type { PlatformSection } from '@db/shared';
import { useI18n } from '../../i18n';
import { apiView, formatDuration } from '../../lib/platformCards';
import { timeoutKey, type RoleLimit } from '../../lib/platformChanges';
import { ChangeButton, PendingBadge, StagedDetail, stagedWith, type Changes } from './changes';
import { PageLink } from './Dashboard';
import { Empty, List, Note, Row, Subheading } from './parts';
import { SkeletonRows } from './Skeleton';

interface ApiCardProps {
  section?: PlatformSection;
  changes: Changes;
  onChangeLimit: (role: RoleLimit) => void;
}

export function ApiCard({ section, changes, onChangeLimit }: ApiCardProps) {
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
          {(role) => {
            const { name, limitMs, inherited } = role;
            const staged = stagedWith(changes, timeoutKey(name));
            return (
              <Row
                key={name}
                name={name}
                badge={staged && <PendingBadge />}
                detail={
                  <>
                    {inherited && limitMs !== undefined && t('platform.api.inherited', { role: 'authenticator' })}
                    <StagedDetail changes={[staged]} />
                  </>
                }
                action={
                  <>
                    <span className="text-foreground select-text">{limit(limitMs)}</span>
                    <ChangeButton
                      changes={changes}
                      staged={staged}
                      label={t('platform.fix.limit')}
                      name={t('platform.fix.limitLabel', { role: name })}
                      onClick={() => onChangeLimit(role)}
                    />
                  </>
                }
              />
            );
          }}
        </List>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Subheading>{t('platform.api.schemas')}</Subheading>
        <PageLink page="dataApi" />
      </div>
      {schemas ? (
        <p className="text-foreground break-words select-text">{format.list(schemas)}</p>
      ) : (
        <Note>{t('platform.api.schemasElsewhere')}</Note>
      )}
    </>
  );
}
