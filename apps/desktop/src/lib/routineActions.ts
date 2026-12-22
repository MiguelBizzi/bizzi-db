import type { T } from '../i18n';

export type RoutineActionId = 'open' | 'edit' | 'openSql' | 'copyName' | 'drop';

export interface RoutineActionDescriptor {
  id: RoutineActionId | 'separator';
  label?: string;
  danger?: boolean;
  disabled?: boolean;
  separator?: boolean;
}

export function routineActionDescriptors(opts: {
  t: T;
  kind: 'function' | 'procedure';
  /** SQL-standard bodies can't be form-edited. */
  editable: boolean;
  disabled?: boolean;
  managed?: boolean;
}): RoutineActionDescriptor[] {
  const procedure = opts.kind === 'procedure';
  return [
    { id: 'open', label: opts.t('menu.context.open') },
    { id: 'edit', label: opts.t(procedure ? 'menu.context.routine.editProcedure' : 'menu.context.routine.editFunction'), disabled: !opts.editable || opts.disabled || opts.managed },
    { id: 'openSql', label: opts.t('menu.context.routine.openDefinition'), disabled: opts.disabled },
    { id: 'copyName', label: opts.t('menu.context.routine.copySignature') },
    { id: 'separator', separator: true },
    { id: 'drop', label: opts.t(
        procedure ? 'menu.context.routine.deleteProcedure' : 'menu.context.routine.deleteFunction'
      ), danger: true, disabled: opts.disabled || opts.managed },
  ];
}
