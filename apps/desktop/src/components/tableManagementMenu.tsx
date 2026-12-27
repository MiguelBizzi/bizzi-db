import type { ReactNode } from 'react';
import { Code, Copy, Edit3, Eraser, FileInput, FilePlus2, ListTree, Table, Trash2 } from 'lucide-react';
import type { T } from '../i18n';
import type { CollectionSchema, TableSchema } from '../types';
import { shortcutLabel } from '../lib/commands/shortcutLabel';
import { collectionIndexesManageable, collectionWritable } from '../lib/document/collectionView';
import {
  tableActionDescriptors,
  type TableActionId,
} from '../lib/tableActions';
import type { ContextMenuItem } from './ui/ContextMenu';

const ICONS: Record<TableActionId, ReactNode> = {
  open: <Table className="w-3.5 h-3.5" />,
  openSql: <Code className="w-3.5 h-3.5" />,
  edit: <Edit3 className="w-3.5 h-3.5" />,
  newIndex: <ListTree className="w-3.5 h-3.5" />,
  import: <FileInput className="w-3.5 h-3.5" />,
  copySchema: <Copy className="w-3.5 h-3.5" />,
  empty: <Eraser className="w-3.5 h-3.5" />,
  delete: <Trash2 className="w-3.5 h-3.5" />,
};

export interface TableManagementHandlers {
  onOpen: (table: TableSchema) => void;
  onOpenSql: (table: TableSchema) => void;
  onEdit?: (table: TableSchema) => void;
  onNewIndex?: (table: TableSchema) => void;
  onImport?: (table: TableSchema) => void;
  onCopySchema: (table: TableSchema) => void;
  onEmpty: (table: TableSchema) => void;
  onDelete: (table: TableSchema) => void;
}

export function tableManagementMenuItems(
  t: T,
  table: TableSchema,
  handlers: TableManagementHandlers,
  opts?: { hideEdit?: boolean }
): ContextMenuItem[] {
  return tableActionDescriptors({
    t,
    isView: table.isView,
    hideEdit: opts?.hideEdit,
    managed: table.managed,
    rowsReadOnly: table.rowsReadOnly,
  }).map((item) => {
    if (item.separator) {
      return { id: item.id, label: '', separator: true };
    }
    const id = item.id as TableActionId;
    const run = {
      open: handlers.onOpen,
      openSql: handlers.onOpenSql,
      edit: handlers.onEdit,
      newIndex: handlers.onNewIndex,
      import: handlers.onImport,
      copySchema: handlers.onCopySchema,
      empty: handlers.onEmpty,
      delete: handlers.onDelete,
    }[id];
    return {
      id,
      label: item.label ?? '',
      hint: id === 'import' ? shortcutLabel('file.import') : undefined,
      danger: item.danger,
      disabled: item.disabled || !run,
      icon: ICONS[id],
      onSelect: run ? () => run(table) : undefined,
    };
  });
}

export interface CollectionMenuHandlers {
  onOpen: (collection: CollectionSchema) => void;
  onEdit: (collection: CollectionSchema) => void;
  onInsertDocument: (collection: CollectionSchema) => void;
  onNewIndex: (collection: CollectionSchema) => void;
  onImport: (collection: CollectionSchema) => void;
  onEmpty: (collection: CollectionSchema) => void;
  onDrop: (collection: CollectionSchema) => void;
}

export function collectionMenuItems(
  t: T,
  collection: CollectionSchema,
  handlers: CollectionMenuHandlers,
  opts?: { disabled?: boolean }
): ContextMenuItem[] {
  const writable = collectionWritable(collection) && !opts?.disabled;
  const indexable = collectionIndexesManageable(collection) && !opts?.disabled;
  return [
    {
      id: 'open',
      label: t('menu.context.open'),
      icon: <Table className="w-3.5 h-3.5" />,
      onSelect: () => handlers.onOpen(collection),
    },
    {
      id: 'edit',
      label: t('menu.context.collection.edit'),
      icon: <Edit3 className="w-3.5 h-3.5" />,
      onSelect: () => handlers.onEdit(collection),
    },
    {
      id: 'insertDocument',
      label: t('menu.context.collection.insertDocument'),
      hint: shortcutLabel('edit.insertRow'),
      icon: <FilePlus2 className="w-3.5 h-3.5" />,
      disabled: !writable,
      onSelect: () => handlers.onInsertDocument(collection),
    },
    {
      id: 'newIndex',
      label: t('menu.context.collection.newIndex'),
      hint: shortcutLabel('file.newIndex'),
      icon: <ListTree className="w-3.5 h-3.5" />,
      disabled: !indexable,
      onSelect: () => handlers.onNewIndex(collection),
    },
    {
      id: 'import',
      label: t('menu.context.import'),
      hint: shortcutLabel('file.import'),
      icon: <FileInput className="w-3.5 h-3.5" />,
      disabled: !writable,
      onSelect: () => handlers.onImport(collection),
    },
    { id: 'sep-drop', label: '', separator: true },
    {
      id: 'empty',
      label: t('menu.context.collection.empty'),
      danger: true,
      icon: <Eraser className="w-3.5 h-3.5" />,
      disabled: !writable,
      onSelect: () => handlers.onEmpty(collection),
    },
    {
      id: 'drop',
      label: t('menu.context.collection.drop'),
      danger: true,
      icon: <Trash2 className="w-3.5 h-3.5" />,
      disabled: Boolean(opts?.disabled),
      onSelect: () => handlers.onDrop(collection),
    },
  ];
}
