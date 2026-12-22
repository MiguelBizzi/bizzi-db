import type { PlatformSection } from '@db/shared';
import { useI18n } from '../../i18n';
import { authView, type CountedSection } from '../../lib/platformCards';
import { metricValue } from '../../lib/platformOverview';
import { CountNotice } from './CountNotice';
import { Badge, Facts, List, Metrics, Note, Row, Subheading, useCount } from './parts';
import { SkeletonRows } from './Skeleton';

const METRICS = [
  'users',
  'newLast7Days',
  'newLast30Days',
  'signedInLast7Days',
  'confirmed',
  'unconfirmed',
  'anonymous',
  'banned',
  'mfa',
  'sessions',
  'deleted',
] as const;
/** Older projects have no column or table for these, or the role cannot read them. */
const OPTIONAL = new Set<string>(['banned', 'mfa', 'sessions']);

interface AuthCardProps extends CountedSection {
  section?: PlatformSection;
  openButton: (label: string, schema: string, name: string) => React.ReactNode;
}

export function AuthCard({ section, state, error, openButton }: AuthCardProps) {
  const { t, format } = useI18n();
  const counted = state === 'counting' ? undefined : section;
  const count = useCount(counted);
  const view = section && authView(section);
  const shown = METRICS.filter((key) => {
    if (key === 'deleted') return counted && metricValue(counted, key);
    return !counted || !OPTIONAL.has(key) || metricValue(counted, key) !== undefined;
  });
  const newest = view?.newest ?? [];
  return (
    <>
      {state !== 'tooLarge' && state !== 'uncounted' && (
        <Metrics items={shown.map((key) => ({ label: t(`platform.auth.${key}`), value: count(key) }))} />
      )}
      <CountNotice section={section} state={state} error={error} estimate="usersEstimate" what="users" />
      {view && view.providers.length > 0 && (
        <>
          <Subheading>{t('platform.auth.providers')}</Subheading>
          <Note>{t('platform.auth.providersNote')}</Note>
          <Facts
            items={view.providers.map(({ name, users }) => ({
              label: name,
              value: t('platform.auth.userCount', { count: users, amount: format.number(users) }),
            }))}
          />
        </>
      )}
      {!view || (state === 'counting' && newest.length === 0) ? (
        <SkeletonRows count={3} />
      ) : (
        newest.length > 0 && (
          <>
            <Subheading>{t('platform.auth.newest')}</Subheading>
            <List items={newest} label={t('platform.auth.newest')}>
              {(user) => (
                <Row
                  key={user.id}
                  name={user.contact ?? (user.anonymous ? t('platform.auth.anonymousUser') : user.id)}
                  badge={
                    <>
                      {!user.anonymous && (
                        <Badge tone={user.unconfirmed ? 'warning' : 'good'}>
                          {t(user.unconfirmed ? 'platform.auth.notConfirmed' : 'platform.auth.isConfirmed')}
                        </Badge>
                      )}
                      {user.banned && (
                        <Badge tone="danger">
                          {user.bannedUntil
                            ? t('platform.auth.bannedUntil', { date: format.date(user.bannedUntil) })
                            : t('platform.auth.isBanned')}
                        </Badge>
                      )}
                    </>
                  }
                  detail={[
                    user.provider,
                    user.createdAt && t('platform.auth.created', { when: format.relative(user.createdAt) }),
                    user.lastSignInAt
                      ? t('platform.auth.signedIn', { when: format.relative(user.lastSignInAt) })
                      : t('platform.auth.neverSignedIn'),
                  ]
                    .filter(Boolean)
                    .join(' • ')}
                />
              )}
            </List>
          </>
        )
      )}
      <div className="flex flex-wrap gap-2">
        {openButton(t('platform.auth.openUsers'), 'auth', 'users')}
        {openButton(t('platform.auth.openSessions'), 'auth', 'sessions')}
      </div>
    </>
  );
}
