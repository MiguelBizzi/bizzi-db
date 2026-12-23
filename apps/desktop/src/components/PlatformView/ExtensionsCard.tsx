import { useState } from 'react';
import { Search } from 'lucide-react';
import type { PlatformSection } from '@db/shared';
import { useI18n } from '../../i18n';
import { extensionsView } from '../../lib/platformCards';
import { extensionKey, extensionStep, extensionUpdateStep, REQUIRED_EXTENSION, stagedFirst } from '../../lib/platformChanges';
import { ChangeButton, PendingBadge, StagedDetail, stagedWith, type Changes } from './changes';
import { Badge, Empty, List, Metrics, Row, Subheading, useCount } from './parts';
import { SkeletonRows } from './Skeleton';

type Extension = ReturnType<typeof extensionsView>['installed'][number];

export function ExtensionsCard({ section, changes }: { section?: PlatformSection; changes: Changes }) {
  const { t, format } = useI18n();
  const [query, setQuery] = useState('');
  const count = useCount(section);
  const stagedFor = ({ name }: { name: string }) => stagedWith(changes, extensionKey(name));
  const kept = new Set(changes.staged.filter((change) => change.objectKind === 'extension').map(({ name }) => name));
  const view = section && extensionsView(section, query, kept);

  const updateButton = ({ name, newVersion }: Extension) =>
    newVersion && (
      <ChangeButton
        changes={changes}
        staged={undefined}
        label={t('platform.fix.update')}
        name={t('platform.fix.updateLabel', { name, version: newVersion })}
        onClick={() => changes.run(extensionUpdateStep({ name, newVersion }, changes.context))}
      />
    );

  const list = (label: string, items: Extension[], enable: boolean) => (
    <List items={stagedFirst(items, (extension) => Boolean(stagedFor(extension)))} label={label}>
      {(extension) => (
        <Row
          key={extension.name}
          name={extension.name}
          badge={
            <>
              {extension.newVersion && (
                <Badge>{t('platform.extensions.newVersion', { version: extension.newVersion })}</Badge>
              )}
              {stagedFor(extension) && <PendingBadge />}
            </>
          }
          detail={
            <>
              {extension.schema && <span className="font-mono">{extension.schema}</span>}
              {extension.schema && extension.comment && ' • '}
              {extension.comment}
              <StagedDetail changes={[stagedFor(extension)]} />
            </>
          }
          action={
            <>
              <span className="font-mono text-muted-foreground select-text">{extension.version}</span>
              {!stagedFor(extension) && updateButton(extension)}
              {(extension.name !== REQUIRED_EXTENSION || stagedFor(extension)) && (
                <ChangeButton
                  changes={changes}
                  staged={stagedFor(extension)}
                  label={t(enable ? 'platform.fix.enable' : 'platform.fix.disable')}
                  name={t(enable ? 'platform.fix.enableLabel' : 'platform.fix.disableLabel', { name: extension.name })}
                  onClick={() => changes.run(extensionStep(extension, enable, changes.context))}
                />
              )}
            </>
          }
        />
      )}
    </List>
  );

  return (
    <>
      <Metrics
        items={[
          { label: t('platform.extensions.installed'), value: count('installed') },
          { label: t('platform.extensions.available'), value: count('available') },
        ]}
      />
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 w-3.5 h-3.5 -translate-y-1/2 text-muted-foreground" />
        <input
          type="search"
          value={query}
          disabled={!section}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('platform.extensions.search')}
          aria-label={t('platform.extensions.search')}
          className="w-full rounded-lg border border-border bg-background py-1.5 pl-8 pr-2.5 font-mono placeholder:font-label text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary"
        />
      </div>
      {!view ? (
        <SkeletonRows count={4} />
      ) : (
        <>
          {view.installed.length > 0 && (
            <>
              <Subheading>{t('platform.extensions.installed')}</Subheading>
              {list(t('platform.extensions.installed'), view.installed, false)}
            </>
          )}
          {view.available.length > 0 && (
            <>
              <Subheading count={format.number(view.available.length)}>{t('platform.extensions.available')}</Subheading>
              {list(t('platform.extensions.available'), view.available, true)}
            </>
          )}
          {view.installed.length + view.available.length === 0 && (
            <Empty>{t(query.trim() ? 'platform.extensions.noMatch' : 'platform.extensions.empty')}</Empty>
          )}
        </>
      )}
    </>
  );
}
