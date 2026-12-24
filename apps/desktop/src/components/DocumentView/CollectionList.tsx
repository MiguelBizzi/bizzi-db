import React, { useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { Clock, Eye, Layers } from 'lucide-react';
import type { CollectionSchema } from '../../types';
import { collectionCountLabel } from '../../lib/document/explorer';
import { ContextMenu } from '../ui/ContextMenu';
import { RowMenuButton } from '../ui/RowMenuButton';
import { useI18n } from '../../i18n';
import { collectionMenuItems, type CollectionMenuHandlers } from '../tableManagementMenu';

interface CollectionListProps {
  collections: CollectionSchema[];
  activeId?: string;
  showDatabase: boolean;
  disabled: boolean;
  handlers: CollectionMenuHandlers;
}

function KindIcon({ kind }: { kind: CollectionSchema['kind'] }) {
  if (kind === 'view') return <Eye className="w-4 h-4 shrink-0 text-amber-400" />;
  if (kind === 'timeseries') return <Clock className="w-4 h-4 shrink-0 text-sky-400" />;
  return <Layers className="w-4 h-4 shrink-0 text-primary" />;
}

export const CollectionList: React.FC<CollectionListProps> = ({
  collections,
  activeId,
  showDatabase,
  disabled,
  handlers,
}) => {
  const { t, format } = useI18n();
  const [menu, setMenu] = useState<{ x: number; y: number; collection: CollectionSchema } | null>(
    null,
  );

  return (
    <>
      {collections.map((collection) => {
        const isActive = collection.id === activeId;
        const badge = collection.kind === 'collection' ? '' : t(collection.kind === 'view' ? 'document.kind.view' : 'document.kind.timeSeries');
        return (
          <div
            key={collection.id}
            title={collection.id}
            className={`group relative rounded-lg border transition-all ${
              isActive
                ? 'bg-primary/20 border-primary/50 text-primary font-medium'
                : 'bg-card/40 border-sidebar-border hover:bg-accent/60 text-card-foreground'
            }`}
            onContextMenu={(event) => {
              event.preventDefault();
              setMenu({ x: event.clientX, y: event.clientY, collection });
            }}
          >
            <div
              onClick={() => handlers.onOpen(collection)}
              className="p-2 pr-8 cursor-pointer flex items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <KindIcon kind={collection.kind} />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-xs font-medium truncate text-foreground">
                      {collection.name}
                    </span>
                    {badge && (
                      <span className="text-[0.5625rem] px-1 rounded bg-amber-500/10 text-amber-400 border border-amber-500/30 font-bold">
                        {badge}
                      </span>
                    )}
                  </div>
                  {showDatabase && (
                    <div className="text-[0.625rem] text-muted-foreground font-mono truncate">
                      {collection.database}
                    </div>
                  )}
                </div>
              </div>
              <span
                className="shrink-0 text-[0.625rem] font-mono px-1.5 rounded bg-muted text-muted-foreground"
                aria-label={t('document.list.documentCount', { count: collectionCountLabel(collection, format) })}
              >
                {collectionCountLabel(collection, format)}
              </span>
            </div>
            <RowMenuButton
              label={t('document.list.actions', { name: collection.name })}
              open={menu?.collection.id === collection.id}
              onOpen={(x, y) => setMenu({ x, y, collection })}
              onClose={() => setMenu(null)}
            />
          </div>
        );
      })}
      <AnimatePresence>
        {menu && (
          <ContextMenu
            key={`${menu.x}:${menu.y}`}
            x={menu.x}
            y={menu.y}
            items={collectionMenuItems(t, menu.collection, handlers, { disabled })}
            onClose={() => setMenu(null)}
          />
        )}
      </AnimatePresence>
    </>
  );
};
