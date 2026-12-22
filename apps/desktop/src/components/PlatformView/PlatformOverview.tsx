import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { AlertTriangle, HardDrive, LayoutDashboard, Puzzle, Radio, ShieldAlert, Users } from 'lucide-react';
import { platformOverview } from '@db/core';
import type { PlatformGroup, PlatformSection } from '@db/shared';
import { useI18n } from '../../i18n';
import {
  enableRowSecurityStep,
  publicationStep,
  rowSecurityLabel,
  type AccessStep,
} from '../../lib/accessChanges';
import { formatIndexSize } from '../../lib/indexInsights';
import { invokeErrorMessage } from '../../lib/invokeError';
import {
  sectionError,
  REALTIME_PUBLICATION,
  bucketFilter,
  bucketsOf,
  cachedOverview,
  createOverviewLoader,
  findTable,
  isCurrent,
  isRestricted,
  isStale,
  metricValue,
  overviewCache,
  overviewSection,
  overviewStatus,
  realtimeView,
  securityView,
  type Bucket,
  type OverviewState,
  type PublishedRow,
} from '../../lib/platformOverview';
import type { StagedSchemaChange } from '../../lib/schemaQueue';
import type { DatabaseSchema, FilterClause, TableSchema } from '../../types';
import { ErrorNotice } from '../ui/ErrorNotice';
import { Select } from '../ui/Select';
import { SkeletonBar, SkeletonRows } from './Skeleton';

const SERVICE = { auth: 'Auth', storage: 'Storage', realtime: 'Realtime' } as const;
const ACTION =
  'shrink-0 px-2 py-1 rounded-lg border border-border bg-muted hover:bg-accent text-foreground text-[11px] transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-muted';
const PENDING = 'px-1.5 py-0.5 rounded border text-[10px] bg-amber-500/10 text-amber-400 border-amber-500/30';
const NOTICE = 'p-3 rounded-lg border border-destructive/30 bg-destructive/10 text-destructive text-xs';

interface Card {
  id: string;
  title: string;
  icon: ReactNode;
  /** Draws the card's skeleton while there is no section. */
  body: (section?: PlatformSection) => ReactNode;
}

interface PlatformOverviewTabProps {
  database: DatabaseSchema;
  /** A new value reloads the overview. */
  revision: number;
  stagedChanges: StagedSchemaChange[];
  onStage: (change: StagedSchemaChange) => void;
  onUnstage: (key: string) => void;
  onOpenTable: (table: TableSchema, filter?: FilterClause) => void;
}

export function PlatformOverviewTab({
  database,
  revision,
  stagedChanges,
  onStage,
  onUnstage,
  onOpenTable,
}: PlatformOverviewTabProps) {
  const { t, format } = useI18n();
  const [state, setState] = useState<OverviewState>();
  const [load] = useState(() => createOverviewLoader(platformOverview, overviewCache, setState));

  useEffect(() => {
    void load(database.id);
  }, [load, database.id, revision]);

  const current = state?.connectionId === database.id ? state : cachedOverview(overviewCache, database.id);
  const { essentials } = current.groups;
  const status = overviewStatus(current);
  const { tables, dialect } = database;
  const disabled = database.status !== 'connected' || !isCurrent(essentials);

  const run = (step: AccessStep) => {
    if (step.kind === 'stage') onStage(step.change);
    else onUnstage(step.key);
  };
  /** Without a section the value is still loading. */
  const count = (section: PlatformSection | undefined, key: string) => {
    if (!section) return undefined;
    const value = metricValue(section, key);
    return value === undefined ? '—' : format.number(value);
  };
  const openButton = (label: string, schema: string, name: string) => {
    const table = findTable(tables, schema, name);
    return (
      <button type="button" className={ACTION} disabled={!table} onClick={() => table && onOpenTable(table)}>
        {label}
      </button>
    );
  };

  const auth = (section?: PlatformSection) => (
    <>
      <Metrics
        items={[
          [t('platform.auth.users'), count(section, 'users')],
          [t('platform.auth.confirmed'), count(section, 'confirmed')],
          [t('platform.auth.anonymous'), count(section, 'anonymous')],
          [t('platform.auth.sessions'), count(section, 'sessions')],
          [t('platform.auth.recent'), count(section, 'signedInLast7Days')],
        ]}
      />
      <div className="flex flex-wrap gap-2">
        {openButton(t('platform.auth.openUsers'), 'auth', 'users')}
        {openButton(t('platform.auth.openSessions'), 'auth', 'sessions')}
      </div>
    </>
  );

  const bucketDetails = (bucket: Bucket) =>
    [
      bucket.isPublic === undefined
        ? undefined
        : t(bucket.isPublic ? 'platform.storage.public' : 'platform.storage.private'),
      t('platform.storage.objectCount', { count: bucket.objects, amount: format.number(bucket.objects) }),
      bucket.sizeLimit === undefined
        ? t('platform.storage.noSizeLimit')
        : t('platform.storage.sizeLimit', { size: formatIndexSize(bucket.sizeLimit, format) }),
      bucket.mimeTypes === undefined
        ? t('platform.storage.anyType')
        : bucket.mimeTypes
          ? t('platform.storage.types', { types: bucket.mimeTypes })
          : t('platform.storage.noTypes'),
    ]
      .filter(Boolean)
      .join(' • ');

  const storageSize = (section?: PlatformSection) => {
    if (!section) return undefined;
    const size = metricValue(section, 'totalBytes');
    return size === undefined ? '—' : formatIndexSize(size, format);
  };

  const storage = (section?: PlatformSection) => {
    const buckets = section && bucketsOf(section);
    const objects = findTable(tables, 'storage', 'objects');
    return (
      <>
        <Metrics
          items={[
            [t('platform.storage.buckets'), count(section, 'buckets')],
            [t('platform.storage.publicBuckets'), count(section, 'publicBuckets')],
            [t('platform.storage.objects'), count(section, 'objects')],
            [t('platform.storage.size'), storageSize(section)],
          ]}
        />
        {!buckets ? (
          <SkeletonRows count={2} />
        ) : buckets.length === 0 ? (
          <Empty>{t('platform.storage.empty')}</Empty>
        ) : (
          <Rows>
            {buckets.map((bucket) => (
              <Row
                key={bucket.id}
                name={bucket.name}
                detail={bucketDetails(bucket)}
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
            ))}
          </Rows>
        )}
      </>
    );
  };

  const publishedAction = (row: PublishedRow) => {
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

  const realtime = () => {
    const view = essentials.overview && realtimeView(tables, essentials.overview, stagedChanges);
    if (view?.missing) {
      return <Empty>{t('platform.realtime.noPublication', { publication: REALTIME_PUBLICATION })}</Empty>;
    }
    if (view?.allTables) return <Empty>{t('platform.realtime.everyTable')}</Empty>;
    const addable = view?.addable ?? [];
    return (
      <>
        <Subheading>{t('platform.realtime.published')}</Subheading>
        {!view ? (
          <SkeletonRows count={2} detail={false} />
        ) : view.rows.length === 0 ? (
          <Empty>{t('platform.realtime.empty')}</Empty>
        ) : (
          <Rows>
            {view.rows.map((row) => (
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
                action={publishedAction(row)}
              />
            ))}
          </Rows>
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
  };

  const security = (section?: PlatformSection) => {
    if (!section) {
      return (
        <>
          <SkeletonBar line="h-4" bar="h-3 w-56" />
          <SkeletonRows count={2} />
        </>
      );
    }
    const { openTables, bypassViews, unprotected } = securityView(tables, section, stagedChanges, dialect);
    if (openTables.length === 0 && bypassViews.length === 0 && unprotected.length === 0) {
      return <Empty>{t('platform.security.empty')}</Empty>;
    }
    return (
      <>
        {openTables.length > 0 && (
          <>
            <Subheading>{t('platform.security.openTables')}</Subheading>
            <p className="text-muted-foreground">{t('platform.security.openTablesNote')}</p>
            <Rows>
              {openTables.map(({ schema, name, table, enabling, stagedKey, warnings }) => (
                <Row
                  key={`${schema}.${name}`}
                  name={`${schema}.${name}`}
                  badge={enabling && <span className={PENDING}>{rowSecurityLabel(true, true, t)}</span>}
                  detail={warnings.map((warning) => (
                    <span key={warning} className="flex items-start gap-1.5 text-amber-400">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      {warning}
                    </span>
                  ))}
                  action={
                    <button
                      type="button"
                      className={ACTION}
                      disabled={disabled || (!table && !enabling)}
                      aria-label={enabling ? undefined : t('platform.security.enableLabel', { name })}
                      onClick={() => {
                        if (stagedKey) onUnstage(stagedKey);
                        else if (table) run(enableRowSecurityStep(table, dialect, t));
                      }}
                    >
                      {enabling ? t('platform.undo') : t('platform.security.enable')}
                    </button>
                  }
                />
              ))}
            </Rows>
          </>
        )}
        {bypassViews.length > 0 && (
          <>
            <Subheading>{t('platform.security.bypassViews')}</Subheading>
            <Rows>
              {bypassViews.map(({ schema, name }) => (
                <Row key={`${schema}.${name}`} name={`${schema}.${name}`} detail={t('platform.security.bypassHint')} />
              ))}
            </Rows>
          </>
        )}
        {unprotected.length > 0 && (
          <>
            <Subheading>{t('platform.security.unprotected')}</Subheading>
            <p className="text-muted-foreground">{t('platform.security.unprotectedNote')}</p>
            <Rows>
              {unprotected.map(({ schema, name, kind }) => (
                <Row key={`${schema}.${name}`} name={`${schema}.${name}`} detail={t(`platform.security.${kind}`)} />
              ))}
            </Rows>
          </>
        )}
      </>
    );
  };

  const extensions = (section?: PlatformSection) =>
    section?.items.length === 0 ? (
      <Empty>{t('platform.extensions.empty')}</Empty>
    ) : (
      <>
        <Metrics items={[[t('platform.extensions.installed'), count(section, 'installed')]]} />
        {section ? (
          <Rows>
            {section.items.map((item) => (
              <Row
                key={item.name}
                name={item.name}
                detail={item.schema}
                action={<span className="shrink-0 text-muted-foreground select-text">{item.details.version}</span>}
              />
            ))}
          </Rows>
        ) : (
          <SkeletonRows count={4} />
        )}
      </>
    );

  const groups: { group: PlatformGroup; cards: Card[] }[] = [
    {
      group: 'essentials',
      cards: [
        { id: 'auth', title: SERVICE.auth, icon: <Users className="w-4 h-4 text-primary" />, body: auth },
        {
          id: 'storage',
          title: SERVICE.storage,
          icon: <HardDrive className="w-4 h-4 text-purple-400" />,
          body: storage,
        },
        {
          id: 'realtime',
          title: SERVICE.realtime,
          icon: <Radio className="w-4 h-4 text-emerald-400" />,
          body: realtime,
        },
        {
          id: 'security',
          title: t('platform.security.title'),
          icon: <ShieldAlert className="w-4 h-4 text-amber-400" />,
          body: security,
        },
        {
          id: 'extensions',
          title: t('platform.extensions.title'),
          icon: <Puzzle className="w-4 h-4 text-sky-400" />,
          body: extensions,
        },
      ],
    },
  ];

  return (
    <div className="flex-1 flex flex-col h-full bg-background overflow-y-auto p-6 font-sans text-foreground space-y-6 select-none">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <h1 className="text-xl font-bold text-foreground flex items-center gap-2">
            <LayoutDashboard className="w-6 h-6 text-emerald-400" />
            <span>{t('platform.title')}</span>
          </h1>
          <p className="text-xs text-muted-foreground font-mono mt-1">
            {t('platform.subtitle', { name: database.name })}
          </p>
        </div>
        <span
          role="status"
          className={status === 'refreshing' ? 'text-xs font-mono text-muted-foreground' : 'sr-only'}
        >
          {status && t(`platform.${status}`)}
        </span>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start font-mono text-xs">
        {groups.map(({ group, cards }) => {
          const { overview, failure, loading } = current.groups[group];
          return (
            <Fragment key={group}>
              {failure && (
                <div className={`${NOTICE} xl:col-span-2 space-y-2`}>
                  <div role="alert" className="space-y-1">
                    <ErrorNotice
                      className="font-sans"
                      message={invokeErrorMessage(failure.cause, t('platform.loadFailed'), t)}
                    />
                    {isStale(current.groups[group]) && <p className="text-amber-400">{t('platform.stale')}</p>}
                  </div>
                  <button type="button" className={ACTION} onClick={() => void load(database.id)}>
                    {t('platform.retry')}
                  </button>
                </div>
              )}
              {cards.map(({ id, title, icon, body }) => {
                const section = overview && overviewSection(overview, id);
                if (!section && (overview || !loading)) return null;
                return (
                  <section key={id} className="min-w-0 p-4 rounded-2xl bg-card border border-border space-y-3">
                    <h2 className="font-bold text-foreground flex items-center gap-2">
                      {icon}
                      {title}
                    </h2>
                    {section && isRestricted(section) && (
                      <p className="flex items-start gap-1.5 text-amber-400">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        {t('platform.restricted')}
                      </p>
                    )}
                    {section?.error !== undefined ? (
                      <ErrorNotice className={NOTICE} message={sectionError(section.error, t)} />
                    ) : (
                      body(section)
                    )}
                  </section>
                );
              })}
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}

function Metrics({ items }: { items: [label: string, value: string | undefined][] }) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
      {items.map(([label, value]) => (
        <div key={label} className="p-3 rounded-xl bg-background border border-border space-y-1">
          <div className="text-[10px] text-muted-foreground break-words">{label}</div>
          <div className="text-lg font-bold text-foreground select-text">
            {value ?? <SkeletonBar line="h-7" bar="h-4 w-12" />}
          </div>
        </div>
      ))}
    </div>
  );
}

function Subheading({ children }: { children: ReactNode }) {
  return <h3 className="font-bold text-foreground">{children}</h3>;
}

function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="border border-dashed border-border rounded-xl p-4 text-center text-muted-foreground">
      {children}
    </div>
  );
}

function Rows({ children }: { children: ReactNode }) {
  return <ul className="divide-y divide-border border border-border rounded-xl overflow-hidden">{children}</ul>;
}

function Row({ name, badge, detail, action }: { name: string; badge?: ReactNode; detail?: ReactNode; action?: ReactNode }) {
  return (
    <li className="flex items-center justify-between gap-3 p-2.5">
      <div className="min-w-0 space-y-0.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-bold text-foreground break-all select-text">{name}</span>
          {badge}
        </div>
        {detail && <div className="text-[10px] text-muted-foreground break-words select-text">{detail}</div>}
      </div>
      {action}
    </li>
  );
}
