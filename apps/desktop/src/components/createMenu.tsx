import { Eye, SquareFunction, Table } from 'lucide-react';
import type { T } from '../i18n';
import { shortcutLabel } from '../lib/commands/shortcutLabel';
import type { ContextMenuItem } from './ui/ContextMenu';

export function createMenuItems(
  t: T,
  handlers: {
    onNewTable?: () => void;
    onNewView?: () => void;
    onNewFunction?: () => void;
  }
): ContextMenuItem[] {
  return [
    {
      id: 'new-table',
      label: t('menu.context.create.table'),
      hint: shortcutLabel('file.newTable'),
      icon: <Table className="w-3.5 h-3.5" />,
      disabled: !handlers.onNewTable,
      onSelect: handlers.onNewTable,
    },
    {
      id: 'new-view',
      label: t('menu.context.create.view'),
      hint: shortcutLabel('file.newView'),
      icon: <Eye className="w-3.5 h-3.5" />,
      disabled: !handlers.onNewView,
      onSelect: handlers.onNewView,
    },
    {
      id: 'new-function',
      label: t('menu.context.create.function'),
      hint: shortcutLabel('file.newFunction'),
      icon: <SquareFunction className="w-3.5 h-3.5" />,
      disabled: !handlers.onNewFunction,
      onSelect: handlers.onNewFunction,
    },
  ];
}
