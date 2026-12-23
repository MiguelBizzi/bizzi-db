import type { ReactNode } from 'react';
import type { PlatformSection } from '@db/shared';
import { useI18n } from '../../i18n';
import { enableRowSecurityStep, rowSecurityLabel } from '../../lib/accessChanges';
import type { RoutineRef } from '../../lib/ddl/types';
import { securityFindings, type Severity } from '../../lib/platformCards';
import {
  executeKey,
  invokerKey,
  invokerStep,
  revokeExecuteStep,
  revokeKey,
  revokeStep,
  searchPathKey,
  searchPathStep,
  stagedFirst,
} from '../../lib/platformChanges';
import { findTable, securityView } from '../../lib/platformOverview';
import type { TableSchema } from '../../types';
import { ChangeButton, PendingBadge, StagedDetail, stagedWith, type Changes } from './changes';
import { ACTION, Badge, Empty, List, Note, PENDING, Row, Subheading, Warning, type Tone } from './parts';
import { SkeletonBar, SkeletonRows } from './Skeleton';

const INVOKER_VIEWS_VERSION = 150000;

const SEVERITIES: Severity[] = ['error', 'warning', 'info'];
const SEVERITY_TONE: Record<Severity, Tone> = { error: 'danger', warning: 'warning', info: 'neutral' };

export function SecurityCounts({ section }: { section: PlatformSection }) {
  const { t, format } = useI18n();
  const { counts } = securityFindings(section);
  return SEVERITIES.filter((severity) => counts[severity] > 0).map((severity) => (
    <Badge key={severity} tone={SEVERITY_TONE[severity]}>
      <span className="font-mono">
        {t(`platform.security.${severity}Count`, { count: counts[severity], amount: format.number(counts[severity]) })}
      </span>
    </Badge>
  ));
}

interface FindingProps<Item> {
  severity: Severity;
  title: string;
  note: string;
  items: Item[];
  children: (item: Item) => ReactNode;
}

function Finding<Item>({ severity, title, note, items, children }: FindingProps<Item>) {
  const { t, format } = useI18n();
  if (items.length === 0) return null;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge tone={SEVERITY_TONE[severity]}>{t(`platform.security.${severity}`)}</Badge>
        <Subheading count={format.number(items.length)}>{title}</Subheading>
      </div>
      <Note>{note}</Note>
      <List items={items} label={title}>
        {children}
      </List>
    </div>
  );
}

interface SecurityCardProps {
  section?: PlatformSection;
  tables: TableSchema[];
  serverVersionNum: number;
  changes: Changes;
  onNewPolicy: (table: TableSchema) => void;
}

export function SecurityCard({ section, tables, serverVersionNum, changes, onNewPolicy }: SecurityCardProps) {
  const { t, format } = useI18n();
  if (!section) {
    return (
      <>
        <SkeletonBar line="h-4" bar="h-3 w-56" />
        <SkeletonRows count={3} />
      </>
    );
  }
  const { context, staged: stagedChanges, disabled, run } = changes;
  const { dialect } = context;
  const stagedView = (view: { schema: string; name: string }) => stagedWith(changes, invokerKey(view));
  const stagedRevoke = (relation: { schema: string; name: string }) => stagedWith(changes, revokeKey(relation));
  const stagedPath = (routine: RoutineRef) => stagedWith(changes, searchPathKey(routine));
  const stagedExecute = (routine: RoutineRef) => stagedWith(changes, executeKey(routine));
  const { openTables, bypassViews, unprotected } = securityView(tables, section, stagedChanges, dialect);
  const { counts, functions, noPolicy } = securityFindings(section);
  if (counts.error + counts.warning + counts.info === 0) return <Empty>{t('platform.security.empty')}</Empty>;

  return (
    <div className="space-y-4">
      <Finding
        severity="error"
        title={t('platform.security.openTables')}
        note={t('platform.security.openTablesNote')}
        items={[...openTables].sort((a, b) => Number(b.enabling) - Number(a.enabling))}
      >
        {({ schema, name, table, enabling, stagedKey, warnings }) => (
          <Row
            key={`${schema}.${name}`}
            name={`${schema}.${name}`}
            badge={enabling && <span className={PENDING}>{rowSecurityLabel(true, true, t)}</span>}
            detail={warnings.length > 0 && warnings.map((warning) => <Warning key={warning}>{warning}</Warning>)}
            action={
              <button
                type="button"
                className={ACTION}
                disabled={disabled || (!table && !enabling)}
                aria-label={enabling ? undefined : t('platform.security.enableLabel', { name })}
                onClick={() => {
                  if (stagedKey) run({ kind: 'unstage', key: stagedKey });
                  else if (table) run(enableRowSecurityStep(table, dialect, t));
                }}
              >
                {enabling ? t('platform.undo') : t('platform.security.enable')}
              </button>
            }
          />
        )}
      </Finding>
      <Finding
        severity="error"
        title={t('platform.security.bypassViews')}
        note={t('platform.security.bypassHint')}
        items={stagedFirst(bypassViews, (view) => Boolean(stagedView(view)))}
      >
        {(view) => {
          const name = `${view.schema}.${view.name}`;
          const staged = stagedView(view);
          return (
            <Row
              key={name}
              name={name}
              badge={staged && <PendingBadge />}
              detail={staged && <StagedDetail changes={[staged]} />}
              action={
                serverVersionNum >= INVOKER_VIEWS_VERSION && (
                  <ChangeButton
                    changes={changes}
                    staged={staged}
                    label={t('platform.fix.invoker')}
                    name={t('platform.fix.invokerLabel', { name })}
                    onClick={() => run(invokerStep(view, context))}
                  />
                )
              }
            />
          );
        }}
      </Finding>
      <Finding
        severity="warning"
        title={t('platform.security.unprotected')}
        note={t('platform.security.unprotectedNote')}
        items={stagedFirst(unprotected, (relation) => Boolean(stagedRevoke(relation)))}
      >
        {(relation) => {
          const name = `${relation.schema}.${relation.name}`;
          const staged = stagedRevoke(relation);
          return (
            <Row
              key={name}
              name={name}
              badge={staged && <PendingBadge />}
              detail={
                <>
                  {t(`platform.security.${relation.kind}`)}
                  <StagedDetail changes={[staged]} />
                </>
              }
              action={
                <ChangeButton
                  changes={changes}
                  staged={staged}
                  label={t('platform.fix.revoke')}
                  name={t('platform.fix.revokeLabel', { name })}
                  onClick={() => run(revokeStep(relation, context))}
                />
              }
            />
          );
        }}
      </Finding>
      <Finding
        severity="warning"
        title={t('platform.security.functions')}
        note={t('platform.security.functionsNote')}
        items={stagedFirst(
          stagedFirst(functions, (routine) => !routine.fixedSearchPath),
          (routine) => Boolean(stagedPath(routine) ?? stagedExecute(routine)),
        )}
      >
        {(routine) => {
          const { signature, roles, fixedSearchPath } = routine;
          const staged = stagedPath(routine);
          const revoking = stagedExecute(routine);
          return (
            <Row
              key={signature}
              name={signature}
              badge={
                <>
                  {!fixedSearchPath && <Badge tone="warning">{t('platform.security.openSearchPath')}</Badge>}
                  {(staged || revoking) && <PendingBadge />}
                </>
              }
              detail={
                <>
                  <span className="font-mono">{t('platform.security.callers', { roles: format.list(roles) })}</span>
                  <StagedDetail changes={[staged, revoking]} />
                </>
              }
              action={
                <>
                  {(!fixedSearchPath || staged) && (
                    <ChangeButton
                      changes={changes}
                      staged={staged}
                      label={t('platform.fix.searchPath')}
                      name={t('platform.fix.searchPathLabel', { name: signature })}
                      onClick={() => run(searchPathStep(routine, context))}
                    />
                  )}
                  <ChangeButton
                    changes={changes}
                    staged={revoking}
                    label={t('platform.fix.revoke')}
                    name={t('platform.fix.revokeExecuteLabel', { name: signature })}
                    onClick={() => run(revokeExecuteStep(routine, context))}
                  />
                </>
              }
            />
          );
        }}
      </Finding>
      <Finding
        severity="info"
        title={t('platform.security.noPolicy')}
        note={t('platform.security.noPolicyNote')}
        items={noPolicy}
      >
        {({ schema, name }) => {
          const table = findTable(tables, schema, name);
          return (
            <Row
              key={`${schema}.${name}`}
              name={`${schema}.${name}`}
              action={
                <button
                  type="button"
                  className={ACTION}
                  disabled={disabled || !table}
                  aria-label={t('platform.fix.policyLabel', { name: `${schema}.${name}` })}
                  onClick={() => table && onNewPolicy(table)}
                >
                  {t('platform.fix.policy')}
                </button>
              }
            />
          );
        }}
      </Finding>
    </div>
  );
}
