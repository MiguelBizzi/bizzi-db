import type { ReactNode } from 'react';
import type { PlatformSection } from '@db/shared';
import { useI18n } from '../../i18n';
import { enableRowSecurityStep, rowSecurityLabel, type AccessStep } from '../../lib/accessChanges';
import { securityFindings, type Severity } from '../../lib/platformCards';
import { securityView } from '../../lib/platformOverview';
import type { StagedSchemaChange } from '../../lib/schemaQueue';
import type { DatabaseDialect, TableSchema } from '../../types';
import { ACTION, Badge, Empty, List, Note, PENDING, Row, Subheading, Warning, type Tone } from './parts';
import { SkeletonBar, SkeletonRows } from './Skeleton';

const SEVERITIES: Severity[] = ['error', 'warning', 'info'];
const SEVERITY_TONE: Record<Severity, Tone> = { error: 'danger', warning: 'warning', info: 'neutral' };

export function SecurityCounts({ section }: { section: PlatformSection }) {
  const { t, format } = useI18n();
  const { counts } = securityFindings(section);
  return SEVERITIES.filter((severity) => counts[severity] > 0).map((severity) => (
    <Badge key={severity} tone={SEVERITY_TONE[severity]}>
      {t(`platform.security.${severity}Count`, { count: counts[severity], amount: format.number(counts[severity]) })}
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
  dialect: DatabaseDialect;
  stagedChanges: StagedSchemaChange[];
  disabled: boolean;
  run: (step: AccessStep) => void;
}

export function SecurityCard({ section, tables, dialect, stagedChanges, disabled, run }: SecurityCardProps) {
  const { t, format } = useI18n();
  if (!section) {
    return (
      <>
        <SkeletonBar line="h-4" bar="h-3 w-56" />
        <SkeletonRows count={3} />
      </>
    );
  }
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
        items={bypassViews}
      >
        {({ schema, name }) => (
          <Row key={`${schema}.${name}`} name={`${schema}.${name}`} />
        )}
      </Finding>
      <Finding
        severity="warning"
        title={t('platform.security.unprotected')}
        note={t('platform.security.unprotectedNote')}
        items={unprotected}
      >
        {({ schema, name, kind }) => (
          <Row key={`${schema}.${name}`} name={`${schema}.${name}`} detail={t(`platform.security.${kind}`)} />
        )}
      </Finding>
      <Finding
        severity="warning"
        title={t('platform.security.functions')}
        note={t('platform.security.functionsNote')}
        items={[...functions].sort((a, b) => Number(a.fixedSearchPath) - Number(b.fixedSearchPath))}
      >
        {({ signature, roles, fixedSearchPath }) => (
          <Row
            key={signature}
            name={signature}
            badge={!fixedSearchPath && <Badge tone="warning">{t('platform.security.openSearchPath')}</Badge>}
            detail={t('platform.security.callers', { roles: format.list(roles) })}
          />
        )}
      </Finding>
      <Finding
        severity="info"
        title={t('platform.security.noPolicy')}
        note={t('platform.security.noPolicyNote')}
        items={noPolicy}
      >
        {({ schema, name }) => (
          <Row key={`${schema}.${name}`} name={`${schema}.${name}`} />
        )}
      </Finding>
    </div>
  );
}
