import type { Translation } from '@db/i18n';
import type { pending as en } from '../en/pending';

export const pending = {
  summary: {
    none: 'Sin cambios preparados',
    waiting: {
      one: '{amount} cambio pendiente de revisión',
      other: '{amount} cambios pendientes de revisión',
    },
  },
  schemaCommitNotice:
    'Los cambios de esquema se confirman de inmediato en este servidor y no se pueden revertir. Las ediciones de filas permanecen en una sola transacción.',
  modeVisual: 'Visual',
  modeQuery: 'Consulta',
  close: 'Cerrar cambios pendientes',
  emptyTitle: 'No hay cambios pendientes',
  emptyBody:
    'Edita una celda, elimina filas o modifica una tabla, índice, vista o función. Lo que esté preparado aparece aquí hasta que lo apruebes o lo descartes.',
  fullScript: 'Script completo',
  copyScript: 'Copiar script',
  copySql: 'Copiar SQL',
  schemaChanges: 'Cambios de esquema · {count}',
  groups: {
    inserts: 'Inserciones · {count}',
    updates: 'Actualizaciones · {count}',
    deletes: 'Eliminaciones · {count}',
  },
  newRow: 'Nueva fila',
  emptyRow: 'Fila vacía',
  confirmOnce: 'Confirma una vez más para aplicar',
  cancelAll: 'Cancelar todo',
  confirmDiscard: 'Confirmar descarte',
  applying: 'Aplicando…',
  confirmCount: 'Confirmar {count}',
  approveAll: 'Aprobar todo ({count})',
  discardTitle: 'Descartar este cambio',
  clickAgain: 'Haz clic de nuevo para aplicar',
  approveTitle: 'Aprobar este cambio',
  confirm: 'Confirmar',
  approve: 'Aprobar',
  runsOutside: 'Se ejecuta fuera de una transacción, después de los demás cambios.',
  objects: {
    function: 'Función',
    procedure: 'Procedimiento',
    validation: 'Validación',
    rowSecurity: 'Seguridad a nivel de fila',
    policy: 'Política',
    publication: 'Publicación',
  },
  badge: {
    insert: 'insertar',
    update: 'actualizar',
    delete: 'eliminar',
    truncate: 'vaciar',
    drop: 'eliminar',
    add: 'agregar',
    alter: 'modificar',
    replace: 'reemplazar',
    recreate: 'recrear',
  },
} satisfies Translation<typeof en>;
