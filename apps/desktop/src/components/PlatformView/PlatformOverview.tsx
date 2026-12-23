import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  CalendarClock,
  Gauge,
  HardDrive,
  KeyRound,
  LayoutDashboard,
  Puzzle,
  Radio,
  Server,
  ShieldAlert,
  Users,
  Webhook,
} from 'lucide-react';
import { platformOverview } from '@db/core';
import { engineMeta } from '@db/database';
import type { PlatformGroup, PlatformSection } from '@db/shared';
import { useI18n } from '../../i18n';
import type { AccessStep } from '../../lib/accessChanges';
import { invokeErrorMessage } from '../../lib/invokeError';
import {
  countedSection,
  expectsSection,
  missingSections,
  pageFailure,
  sectionIsCurrent,
  storageForNewBucket,
} from '../../lib/platformCards';
import { createdBuckets, needsConfirmation, type RoleLimit } from '../../lib/platformChanges';
import {
  bucketsOf,
  cachedOverview,
  createOverviewLoader,
  findTable,
  isCurrent,
  isRestricted,
  metricValue,
  overviewCache,
  overviewSection,
  overviewStatus,
  sectionError,
  type Bucket,
  type OverviewState,
} from '../../lib/platformOverview';
import type { StagedSchemaChange } from '../../lib/schemaQueue';
import { toast } from '../../lib/toast';
import { shortcutLabel } from '../../lib/commands/shortcutLabel';
import type { DatabaseSchema, FilterClause, IndexDefinition, TableSchema } from '../../types';
import { DropIndexModal } from '../SchemaView/DropIndexModal';
import { useMenuModalGate } from '../../lib/commands/useMenuModalGate';
import { ErrorNotice } from '../ui/ErrorNotice';
import { OverlayPresence } from '../ui/OverlayPresence';
import { ApiCard } from './ApiCard';
import { AuthCard, type User } from './AuthCard';
import { BucketDialog } from './BucketDialog';
import { ConfirmDialog } from './ChangeDialog';
import type { Changes } from './changes';
import { DashboardMenu, DashboardOnlyCard } from './Dashboard';
import { ExtensionsCard } from './ExtensionsCard';
import { JobsCard } from './JobsCard';
import { LimitDialog } from './LimitDialog';
import { ACTION, Warning } from './parts';
import { PerformanceCard } from './PerformanceCard';
import { ProjectCard } from './ProjectCard';
import { RealtimeCard } from './RealtimeCard';
import { SecurityCard, SecurityCounts } from './SecurityCard';
import { StorageCard } from './StorageCard';
import { StopQueryDialog, type RunningQuery } from './StopQueryDialog';
import { BanUserDialog, DeleteUserDialog } from './UserDialogs';
import { VaultCard } from './VaultCard';

const SERVICE = { auth: 'Auth', storage: 'Storage', realtime: 'Realtime', api: 'API', vault: 'Vault' } as const;
const NOTICE = 'p-3 rounded-lg border border-destructive/30 bg-destructive/10 text-destructive text-xs';

interface Card {
  id: string;
  group: PlatformGroup;
  title: string;
  icon: ReactNode;
  /** Without one the card spans both. */
  column?: 'left' | 'right';
  /** Beside the title. */
  summary?: (section: PlatformSection) => ReactNode;
  /** At the end of the title's line. */
  actions?: ReactNode;
  /** Draws the card's skeleton while there is no section. */
  body: (section?: PlatformSection) => ReactNode;
}

type Area = 'essentials' | 'details' | 'auth' | 'storage';

type Dialog =
  | { kind: 'ban' | 'delete'; user: User }
  | { kind: 'bucket'; bucket?: Bucket }
  | { kind: 'limit'; role: RoleLimit }
  | { kind: 'stop'; query: RunningQuery }
  | { kind: 'confirm'; change: StagedSchemaChange; area: Area }
  | { kind: 'dropIndex'; table: TableSchema; index: IndexDefinition };

interface PlatformOverviewTabProps {
  database: DatabaseSchema;
  /** The connection's own address, which a tunnel does not change. */
  endpoint?: { host: string; user: string };
  /** A new value reloads the overview. */
  revision: number;
  stagedChanges: StagedSchemaChange[];
  onStage: (change: StagedSchemaChange) => void;
  onUnstage: (key: string) => void;
  onOpenTable: (table: TableSchema, filter?: FilterClause) => void;
  onOpenSql: (sql: string, title: string) => void;
  onNewIndex: (table: TableSchema, columns: string[]) => void;
  onNewPolicy: (table: TableSchema) => void;
  /** Runs a statement at once, outside Pending Changes. */
  onExecute: (sql: string) => Promise<{ rows: Record<string, unknown>[]; error?: string }>;
  /** Opens the new bucket form as soon as the project's buckets are known. */
  newBucketRequested: boolean;
  onNewBucketRequestHandled: () => void;
}

export function PlatformOverviewTab({
  database,
  endpoint,
  revision,
  stagedChanges,
  onStage,
  onUnstage,
  onOpenTable,
  onOpenSql,
  onNewIndex,
  onNewPolicy,
  onExecute,
  newBucketRequested,
  onNewBucketRequestHandled,
}: PlatformOverviewTabProps) {
  const { t, format } = useI18n();
  const [state, setState] = useState<OverviewState>();
  const [load] = useState(() => createOverviewLoader(platformOverview, overviewCache, setState));

  useEffect(() => {
    void load(database.id);
  }, [load, database.id, revision]);

  const [dialog, setDialog] = useState<Dialog>();
  const closeDialog = useCallback(() => setDialog(undefined), []);
  useEffect(() => closeDialog(), [closeDialog, database.id]);
  useMenuModalGate('platform-index', dialog?.kind === 'dropIndex');

  const { groups, ...current } =
    state?.connectionId === database.id ? state : cachedOverview(overviewCache, database.id);
  const { essentials } = groups;
  const status = overviewStatus({ ...current, groups });
  const failure = pageFailure(groups);
  const { tables, dialect } = database;
  const address = (endpoint && engineMeta(dialect)?.platformProject?.(endpoint)) ?? {};
  const connected = database.status === 'connected';

  const storageReady = newBucketRequested ? storageForNewBucket(groups) : 'waiting';
  useEffect(() => {
    if (storageReady === 'waiting') return;
    if (storageReady === 'ready') setDialog({ kind: 'bucket' });
    else toast.error(t('platform.bucket.unavailable'));
    onNewBucketRequestHandled();
  }, [storageReady, onNewBucketRequestHandled, t]);

  const apply = (step: AccessStep) => {
    if (step.kind === 'stage') onStage(step.change);
    else onUnstage(step.key);
  };
  const openButton = (label: string, schema: string, name: string) => {
    const table = findTable(tables, schema, name);
    return (
      <button type="button" className={ACTION} disabled={!table} onClick={() => table && onOpenTable(table)}>
        {label}
      </button>
    );
  };
  const changesWhile = (current: boolean, area: Area): Changes => ({
    context: { dialect, t, format },
    staged: stagedChanges,
    disabled: !connected || !current,
    run: (step) => {
      if (needsConfirmation(step)) setDialog({ kind: 'confirm', change: step.change, area });
      else apply(step);
    },
  });
  const changes: Record<Area, Changes> = {
    essentials: changesWhile(isCurrent(essentials), 'essentials'),
    details: changesWhile(isCurrent(groups.details), 'details'),
    auth: changesWhile(sectionIsCurrent('auth', groups), 'auth'),
    storage: changesWhile(sectionIsCurrent('storage', groups), 'storage'),
  };
  /** For a dialog, which has shown the warnings itself. */
  const confirmed = (area: Area): Changes => ({ ...changes[area], run: apply });
  const { section: storage } = countedSection('storage', groups);
  const { disabled, run } = changes.essentials;
  const access = { tables, dialect, stagedChanges, disabled, run };

  // The columns fill independently, and stand one above the other in a narrow pane. So the left one
  // has health and risk first, and the right one ends with the settings.
  const cards: Card[] = [
    {
      id: 'project',
      group: 'essentials',
      title: t('platform.project.title'),
      icon: <Server className="w-4 h-4 text-emerald-400" />,
      body: (section) => <ProjectCard section={section} address={address} />,
    },
    {
      id: 'security',
      column: 'left',
      group: 'essentials',
      title: t('platform.security.title'),
      icon: <ShieldAlert className="w-4 h-4 text-amber-400" />,
      summary: (section) => <SecurityCounts section={section} />,
      body: (section) => (
        <SecurityCard
          section={section}
          tables={tables}
          serverVersionNum={database.serverVersionNum ?? 0}
          changes={changes.essentials}
          onNewPolicy={onNewPolicy}
        />
      ),
    },
    {
      id: 'performance',
      column: 'left',
      group: 'details',
      title: t('platform.performance.title'),
      icon: <Gauge className="w-4 h-4 text-sky-400" />,
      body: (section) => (
        <PerformanceCard
          section={section}
          tables={tables}
          changes={changes.details}
          onNewIndex={onNewIndex}
          onDropIndex={(table, index) => setDialog({ kind: 'dropIndex', table, index })}
          onOpenSql={onOpenSql}
          onStop={(query) => setDialog({ kind: 'stop', query })}
        />
      ),
    },
    {
      id: 'auth',
      column: 'right',
      group: 'essentials',
      title: SERVICE.auth,
      icon: <Users className="w-4 h-4 text-primary" />,
      body: () => (
        <AuthCard
          {...countedSection('auth', groups)}
          openButton={openButton}
          changes={changes.auth}
          connectionId={database.id}
          revision={revision}
          onBan={(user) => setDialog({ kind: 'ban', user })}
          onDelete={(user) => setDialog({ kind: 'delete', user })}
        />
      ),
    },
    {
      id: 'storage',
      column: 'right',
      group: 'essentials',
      title: SERVICE.storage,
      icon: <HardDrive className="w-4 h-4 text-purple-400" />,
      actions: (
        <button
          type="button"
          className={ACTION}
          disabled={changes.storage.disabled || storage?.error !== undefined}
          title={shortcutLabel('file.newBucket')}
          onClick={() => setDialog({ kind: 'bucket' })}
        >
          {t('platform.bucket.new')}
        </button>
      ),
      body: () => (
        <StorageCard
          {...countedSection('storage', groups)}
          tables={tables}
          onOpenTable={onOpenTable}
          changes={changes.storage}
          onEdit={(bucket) => setDialog({ kind: 'bucket', bucket })}
        />
      ),
    },
    {
      id: 'realtime',
      column: 'right',
      group: 'essentials',
      title: SERVICE.realtime,
      icon: <Radio className="w-4 h-4 text-emerald-400" />,
      body: () => <RealtimeCard overview={essentials.overview} {...access} />,
    },
    {
      id: 'jobs',
      column: 'right',
      group: 'details',
      title: t('platform.jobs.title'),
      icon: <CalendarClock className="w-4 h-4 text-amber-400" />,
      body: (section) => <JobsCard section={section} changes={changes.details} />,
    },
    {
      id: 'api',
      column: 'right',
      group: 'details',
      title: SERVICE.api,
      icon: <Webhook className="w-4 h-4 text-primary" />,
      body: (section) => (
        <ApiCard
          section={section}
          changes={changes.details}
          onChangeLimit={(role) => setDialog({ kind: 'limit', role })}
        />
      ),
    },
    {
      id: 'extensions',
      column: 'right',
      group: 'essentials',
      title: t('platform.extensions.title'),
      icon: <Puzzle className="w-4 h-4 text-sky-400" />,
      body: (section) => <ExtensionsCard section={section} changes={changes.essentials} />,
    },
    {
      id: 'vault',
      column: 'right',
      group: 'details',
      title: SERVICE.vault,
      icon: <KeyRound className="w-4 h-4 text-purple-400" />,
      body: (section) => <VaultCard section={section} />,
    },
  ];

  const draw = ({ id, group, column, title, icon, summary, actions, body }: Card) => {
    const { overview, loading } = groups[group];
    const section = overview && overviewSection(overview, id);
    if (!section && (overview || !loading || !expectsSection(id, essentials))) return null;
    const readable = section && section.error === undefined;
    return (
      <section
        key={id}
        className={`min-w-0 p-4 rounded-2xl bg-card border border-border space-y-3 ${column ? '' : 'xl:col-span-2'}`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-bold text-foreground flex items-center gap-2">
            {icon}
            {title}
          </h2>
          {readable && summary?.(section)}
          <div className="ml-auto flex items-center gap-2">
            {actions}
            <DashboardMenu card={id} title={title} />
          </div>
        </div>
        {section && isRestricted(section) && <Warning>{t('platform.restricted')}</Warning>}
        {section?.error !== undefined ? (
          <ErrorNotice className={NOTICE} message={sectionError(section.error, t)} />
        ) : (
          body(section)
        )}
      </section>
    );
  };
  const inColumn = (column: Card['column']) => cards.filter((card) => card.column === column).map(draw);
  const missing = missingSections(cards, groups).map((id) => cards.find((card) => card.id === id)?.title ?? id);

  return (
    <div className="flex-1 flex flex-col h-full bg-background overflow-y-auto p-6 font-sans text-foreground space-y-6 select-none">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <h1 className="text-xl font-bold text-foreground flex items-center gap-2">
            <LayoutDashboard className="w-6 h-6 text-emerald-400" />
            <span>{t('platform.title')}</span>
          </h1>
          <p className="text-xs text-muted-foreground font-label mt-1">
            {t('platform.subtitle', { name: database.name })}
          </p>
        </div>
        <span
          role="status"
          className={status === 'refreshing' ? 'text-xs font-label text-muted-foreground' : 'sr-only'}
        >
          {status && t(`platform.${status}`)}
        </span>
      </div>

      {failure && (
        <div className={`${NOTICE} font-label space-y-2`}>
          <div role="alert" className="space-y-1">
            <ErrorNotice
              className="font-sans"
              message={invokeErrorMessage(failure.cause, t('platform.loadFailed'), t)}
            />
            {failure.left !== 'nothing' && (
              <p className="text-amber-700 dark:text-amber-400">{t(failure.left === 'old' ? 'platform.stale' : 'platform.partial')}</p>
            )}
            {failure.left !== 'nothing' && missing.length > 0 && (
              <p className="text-foreground">{t('platform.missing', { cards: format.list(missing) })}</p>
            )}
          </div>
          <button type="button" className={ACTION} onClick={() => void load(database.id)}>
            {t('platform.retry')}
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start font-label text-xs">
        {inColumn(undefined)}
        <div className="min-w-0 flex flex-col gap-6">{inColumn('left')}</div>
        <div className="min-w-0 flex flex-col gap-6">{inColumn('right')}</div>
        <DashboardOnlyCard />
      </div>

      <OverlayPresence isOpen={dialog !== undefined && dialog.kind !== 'dropIndex'}>
        {dialog?.kind === 'ban' && <BanUserDialog user={dialog.user} changes={confirmed('auth')} onClose={closeDialog} />}
        {dialog?.kind === 'delete' && (
          <DeleteUserDialog user={dialog.user} changes={confirmed('auth')} onClose={closeDialog} />
        )}
        {dialog?.kind === 'bucket' && (
          <BucketDialog
            bucket={dialog.bucket}
            taken={[
              ...(storage ? bucketsOf(storage) : []).map(({ name }) => name),
              ...createdBuckets(stagedChanges).map(({ name }) => name),
            ]}
            known={{
              sizeLimit: Boolean(storage && metricValue(storage, 'sizeLimitsKnown')),
              mimeTypes: Boolean(storage && metricValue(storage, 'fileTypesKnown')),
            }}
            changes={confirmed('storage')}
            onClose={closeDialog}
          />
        )}
        {dialog?.kind === 'limit' && (
          <LimitDialog role={dialog.role} changes={confirmed('details')} onClose={closeDialog} />
        )}
        {dialog?.kind === 'stop' && (
          <StopQueryDialog
            query={dialog.query}
            dialect={dialect}
            disabled={changes.details.disabled}
            onExecute={onExecute}
            onStopped={() => void load(database.id)}
            onClose={closeDialog}
          />
        )}
        {dialog?.kind === 'confirm' && (
          <ConfirmDialog
            change={dialog.change}
            disabled={changes[dialog.area].disabled}
            onSubmit={() => {
              onStage(dialog.change);
              closeDialog();
            }}
            onClose={closeDialog}
          />
        )}
      </OverlayPresence>
      {dialog?.kind === 'dropIndex' && (
        <DropIndexModal
          isOpen
          table={dialog.table}
          index={dialog.index}
          dialect={dialect}
          disabled={changes.details.disabled}
          onClose={closeDialog}
          onStage={onStage}
        />
      )}
    </div>
  );
}
