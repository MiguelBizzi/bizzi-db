import { useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { Ban, LogOut, MailCheck, Trash2 } from 'lucide-react';
import type { PlatformSection } from '@db/shared';
import { useI18n } from '../../i18n';
import { authView, type CountedSection } from '../../lib/platformCards';
import {
  banStep,
  confirmEmailStep,
  signOutStep,
  stagedFirst,
  stagedForUser,
} from '../../lib/platformChanges';
import { metricValue } from '../../lib/platformOverview';
import { ContextMenu, type ContextMenuItem } from '../ui/ContextMenu';
import { RowMenuButton } from '../ui/RowMenuButton';
import { PendingBadge, StagedDetail, type Changes } from './changes';
import { CountNotice } from './CountNotice';
import { useUserLink } from './Dashboard';
import { ACTION, Badge, Facts, List, Metrics, Note, Row, Subheading, useCount } from './parts';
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

export type User = ReturnType<typeof authView>['newest'][number];

interface AuthCardProps extends CountedSection {
  section?: PlatformSection;
  openButton: (label: string, schema: string, name: string) => React.ReactNode;
  changes: Changes;
  onBan: (user: User) => void;
  onDelete: (user: User) => void;
}

export function AuthCard({ section, state, error, openButton, changes, onBan, onDelete }: AuthCardProps) {
  const { t, format } = useI18n();
  const counted = state === 'counting' ? undefined : section;
  const count = useCount(counted);
  const view = section && authView(section);
  const shown = METRICS.filter((key) => {
    if (key === 'deleted') return counted && metricValue(counted, key);
    return !counted || !OPTIONAL.has(key) || metricValue(counted, key) !== undefined;
  });
  const [menu, setMenu] = useState<{ userId: string; x: number; y: number }>();
  const stagedFor = (user: User) => stagedForUser(changes.staged, user.id);
  const newest = stagedFirst(view?.newest ?? [], (user) => stagedFor(user).length > 0);
  const target = newest.find((user) => user.id === menu?.userId);
  const { context, disabled, run } = changes;
  const userLink = useUserLink();
  const contactOf = (user: User) => user.contact ?? (user.anonymous ? t('platform.auth.anonymousUser') : user.id);

  const menuItems = (user: User): ContextMenuItem[] => [
    ...(user.emailUnconfirmed
      ? [
          {
            id: 'confirm',
            label: t('platform.user.confirmEmail'),
            icon: <MailCheck className="w-3.5 h-3.5" />,
            onSelect: () => run(confirmEmailStep(user, context)),
          },
        ]
      : []),
    {
      id: 'ban',
      label: t(user.banned ? 'platform.user.unban' : 'platform.user.ban'),
      icon: <Ban className="w-3.5 h-3.5" />,
      onSelect: () => (user.banned ? run(banStep(user, 'lift', context)) : onBan(user)),
    },
    {
      id: 'signOut',
      label: t('platform.user.signOut'),
      icon: <LogOut className="w-3.5 h-3.5" />,
      onSelect: () => run(signOutStep(user, context)),
    },
    ...userLink(user.id),
    { id: 'separator', label: '', separator: true },
    {
      id: 'delete',
      label: t('platform.user.delete'),
      icon: <Trash2 className="w-3.5 h-3.5" />,
      danger: true,
      onSelect: () => onDelete(user),
    },
  ];
  const actions = (user: User) => {
    const staged = stagedFor(user);
    return (
      <>
        {staged.length > 0 && (
          <button
            type="button"
            className={ACTION}
            disabled={disabled}
            aria-label={`${t('platform.undo')}: ${format.list(staged.map(({ title }) => title))}`}
            onClick={() => staged.forEach(({ key }) => run({ kind: 'unstage', key }))}
          >
            {t('platform.undo')}
          </button>
        )}
        {!disabled && !staged.some(({ action }) => action === 'drop') && (
          <span className="relative group w-8 h-7">
            <RowMenuButton
              label={t('platform.user.actions', { user: contactOf(user) })}
              open={menu?.userId === user.id}
              onOpen={(x, y) => setMenu({ userId: user.id, x, y })}
              onClose={() => setMenu(undefined)}
            />
          </span>
        )}
      </>
    );
  };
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
                  name={contactOf(user)}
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
                      {stagedFor(user).length > 0 && <PendingBadge />}
                    </>
                  }
                  action={actions(user)}
                  detail={
                    <>
                      {[
                        user.provider,
                        user.createdAt && t('platform.auth.created', { when: format.relative(user.createdAt) }),
                        user.lastSignInAt
                          ? t('platform.auth.signedIn', { when: format.relative(user.lastSignInAt) })
                          : t('platform.auth.neverSignedIn'),
                      ]
                        .filter(Boolean)
                        .join(' • ')}
                      <StagedDetail changes={stagedFor(user)} />
                    </>
                  }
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
      <AnimatePresence>
        {menu && target && !disabled && (
          <ContextMenu
            key={target.id}
            x={menu.x}
            y={menu.y}
            items={menuItems(target)}
            onClose={() => setMenu(undefined)}
          />
        )}
      </AnimatePresence>
    </>
  );
}
