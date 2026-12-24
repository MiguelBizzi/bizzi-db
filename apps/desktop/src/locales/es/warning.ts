import type { Translation } from '@db/i18n';
import type { warning as en } from '../en/warning';

export const warning = {
  title: '¿Ejecutar esto en producción?',
  updateAll: 'UPDATE sin WHERE puede cambiar todas las filas.',
  deleteAll: 'DELETE sin WHERE puede borrar todas las filas.',
  updateAllDocuments: 'Un filtro vacío cambia todos los documentos.',
  deleteAllDocuments: 'Un filtro vacío borra todos los documentos.',
  truncate: 'TRUNCATE borra todas las filas.',
  drop: 'DROP elimina {name} definitivamente.',
  dropUnnamed: 'Este DROP no se puede deshacer.',
  destructiveAlter: 'Este ALTER puede perder datos.',
  mayHaveMore: 'Solo se muestran los primeros {count} comandos. Puede haber más.',
  code: 'Comandos que requieren atención',
  run: 'Ejecutar de todos modos',
  turnOff: 'Puedes desactivar este aviso en <link>Configuración > Seguridad</link>.',
  connectionChanged: 'La conexión cambió, así que no se ejecutó nada.',
} satisfies Translation<typeof en>;
