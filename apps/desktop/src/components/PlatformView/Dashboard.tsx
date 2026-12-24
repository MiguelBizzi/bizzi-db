import { createContext, useContext, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { ExternalLink } from 'lucide-react';
import { useI18n, type T } from '../../i18n';
import { shortcutLabel } from '../../lib/commands/shortcutLabel';
import {
  bucketUrl,
  CARD_PAGES,
  DASHBOARD_ONLY,
  dashboardUrl,
  userUrl,
  type DashboardPage,
} from '../../lib/supabaseLinks';
import { ContextMenu, type ContextMenuItem } from '../ui/ContextMenu';
import { ACTION, Note, Row } from './parts';

interface Dashboard {
  projectRef: string;
  open: (url: string) => void;
}

/** Without a value, as on a local or self-hosted project, every link of this file is hidden. */
export const DashboardContext = createContext<Dashboard | undefined>(undefined);

const LINK = `${ACTION} inline-flex items-center gap-1`;

function OpensBrowser() {
  const { t } = useI18n();
  return <ExternalLink role="img" aria-label={t('platform.dashboard.opensBrowser')} className="w-3 h-3 shrink-0" />;
}

function LinkButton({ label, name, url }: { label: string; name: string; url: (projectRef: string) => string }) {
  const { t } = useI18n();
  const dashboard = useContext(DashboardContext);
  if (!dashboard) return null;
  return (
    <button
      type="button"
      className={LINK}
      aria-label={`${name} (${t('platform.dashboard.opensBrowser')})`}
      title={t('platform.dashboard.signIn')}
      onClick={() => dashboard.open(url(dashboard.projectRef))}
    >
      {label}
      <OpensBrowser />
    </button>
  );
}

/** `short` is for a row already named after the page. */
export function PageLink({ page, short = false }: { page: DashboardPage; short?: boolean }) {
  const { t } = useI18n();
  const name = t(`platform.dashboard.pages.${page}`);
  const open = t('platform.dashboard.open');
  return (
    <LinkButton
      label={short ? open : name}
      name={short ? `${open}: ${name}` : name}
      url={(ref) => dashboardUrl(ref, page)}
    />
  );
}

export function BucketLink({ id, name }: { id: string; name: string }) {
  const { t } = useI18n();
  return (
    <LinkButton
      label={t('platform.dashboard.open')}
      name={t('platform.dashboard.openBucket', { name })}
      url={(ref) => bucketUrl(ref, id)}
    />
  );
}

export function useUserLink(): (userId: string) => ContextMenuItem[] {
  const { t } = useI18n();
  const dashboard = useContext(DashboardContext);
  return (userId) =>
    dashboard
      ? [
          {
            id: 'dashboard',
            label: t('platform.dashboard.open'),
            icon: <OpensBrowser />,
            onSelect: () => dashboard.open(userUrl(dashboard.projectRef, userId)),
          },
        ]
      : [];
}

export function dashboardItems(
  pages: readonly DashboardPage[],
  t: T,
  onSelect: (page: DashboardPage) => void,
): ContextMenuItem[] {
  return pages.map((page) => ({
    id: page,
    label: t(`platform.dashboard.pages.${page}`),
    hint: page === 'home' ? shortcutLabel('view.dashboard') : undefined,
    icon: <OpensBrowser />,
    onSelect: () => onSelect(page),
  }));
}

/** The dashboard's pages about one card. */
export function DashboardMenu({ card, title }: { card: string; title: string }) {
  const { t } = useI18n();
  const dashboard = useContext(DashboardContext);
  const [menu, setMenu] = useState<{ x: number; y: number }>();
  const pages: readonly DashboardPage[] | undefined = CARD_PAGES[card as keyof typeof CARD_PAGES];
  if (!dashboard || !pages) return null;
  return (
    <>
      <button
        type="button"
        className={LINK}
        aria-haspopup="menu"
        aria-expanded={Boolean(menu)}
        aria-label={`${t('platform.dashboard.open')}: ${title}`}
        title={t('platform.dashboard.signIn')}
        data-menu-trigger
        onClick={(event) => {
          const { left, bottom } = event.currentTarget.getBoundingClientRect();
          setMenu(menu ? undefined : { x: left, y: bottom + 4 });
        }}
      >
        {t('platform.dashboard.open')}
        <ExternalLink className="w-3 h-3 shrink-0" aria-hidden />
      </button>
      <AnimatePresence>
        {menu && (
          <ContextMenu
            x={menu.x}
            y={menu.y}
            items={dashboardItems(pages, t, (page) => dashboard.open(dashboardUrl(dashboard.projectRef, page)))}
            onClose={() => setMenu(undefined)}
          />
        )}
      </AnimatePresence>
    </>
  );
}

export function DashboardOnlyCard() {
  const { t } = useI18n();
  if (!useContext(DashboardContext)) return null;
  return (
    <section className="min-w-0 p-4 rounded-2xl bg-card border border-border space-y-3 xl:col-span-2">
      <h2 className="font-bold text-foreground flex items-center gap-2">
        <ExternalLink className="w-4 h-4 text-emerald-400" aria-hidden />
        {t('platform.dashboard.only.title')}
      </h2>
      <Note>{t('platform.dashboard.only.intro')}</Note>
      <ul
        aria-label={t('platform.dashboard.only.title')}
        className="divide-y divide-border border border-border rounded-xl overflow-hidden"
      >
        {DASHBOARD_ONLY.map(({ id, pages }) => (
          <Row
            key={id}
            name={<span className="font-label">{t(`platform.dashboard.pages.${id}`)}</span>}
            detail={t(`platform.dashboard.only.${id}`)}
            action={pages.map((page) => <PageLink key={page} page={page} short={page === id} />)}
          />
        ))}
      </ul>
    </section>
  );
}
