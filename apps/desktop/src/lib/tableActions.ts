import type { T } from '../i18n';

export type TableActionId =
  | 'open'
  | 'openSql'
  | 'edit'
  | 'newIndex'
  | 'import'
  | 'copySchema'
  | 'empty'
  | 'delete';

export interface TableActionDescriptor {
  id: TableActionId | 'separator';
  label?: string;
  danger?: boolean;
  disabled?: boolean;
  separator?: boolean;
}

export function tableActionDescriptors(opts: {
  t: T;
  isView?: boolean;
  hideEdit?: boolean;
  managed?: boolean;
  rowsReadOnly?: boolean;
}): TableActionDescriptor[] {
  const isView = Boolean(opts.isView);
  const managed = Boolean(opts.managed);
  const items: TableActionDescriptor[] = [
    { id: 'open', label: opts.t('menu.context.open') },
    { id: 'openSql', label: opts.t('menu.context.table.openSql') },
  ];
  if (!opts.hideEdit) {
    items.push(
      {
        id: 'edit',
        label: opts.t(
          managed
            ? 'menu.context.table.viewStructure'
            : isView
              ? 'menu.context.table.editView'
              : 'menu.context.table.editTable'
        ),
      },
      { id: 'newIndex', label: opts.t('menu.context.table.newIndex'), disabled: isView || managed }
    );
  }
  items.push(
    { id: 'import', label: opts.t('menu.context.import'), disabled: isView || Boolean(opts.rowsReadOnly) },
    { id: 'copySchema', label: opts.t(
        isView ? 'menu.context.table.copyViewDefinition' : 'menu.context.table.copyTableSchema'
      ) },
    { id: 'separator', separator: true },
    {
      id: 'empty',
      label: opts.t('menu.context.table.emptyTable'),
      danger: true,
      disabled: isView || managed,
    },
    {
      id: 'delete',
      label: opts.t(isView ? 'menu.context.table.deleteView' : 'menu.context.table.deleteTable'),
      danger: true,
      disabled: managed,
    }
  );
  return items;
}
