import { useState } from 'react';
import { Search } from 'lucide-react';
import type { PlatformSection } from '@db/shared';
import { useI18n } from '../../i18n';
import { extensionsView } from '../../lib/platformCards';
import { Badge, Empty, List, Metrics, Row, Subheading, useCount } from './parts';
import { SkeletonRows } from './Skeleton';

type Extension = ReturnType<typeof extensionsView>['installed'][number];

export function ExtensionsCard({ section }: { section?: PlatformSection }) {
  const { t, format } = useI18n();
  const [query, setQuery] = useState('');
  const count = useCount(section);
  const view = section && extensionsView(section, query);

  const list = (label: string, items: Extension[]) => (
    <List items={items} label={label}>
      {(extension) => (
        <Row
          key={extension.name}
          name={extension.name}
          badge={
            extension.newVersion && (
              <Badge>{t('platform.extensions.newVersion', { version: extension.newVersion })}</Badge>
            )
          }
          detail={[extension.schema, extension.comment].filter(Boolean).join(' • ')}
          action={<span className="shrink-0 text-muted-foreground select-text">{extension.version}</span>}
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
          className="w-full rounded-lg border border-border bg-background py-1.5 pl-8 pr-2.5 text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary"
        />
      </div>
      {!view ? (
        <SkeletonRows count={4} />
      ) : (
        <>
          {view.installed.length > 0 && (
            <>
              <Subheading>{t('platform.extensions.installed')}</Subheading>
              {list(t('platform.extensions.installed'), view.installed)}
            </>
          )}
          {view.available.length > 0 && (
            <>
              <Subheading count={format.number(view.available.length)}>{t('platform.extensions.available')}</Subheading>
              {list(t('platform.extensions.available'), view.available)}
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
