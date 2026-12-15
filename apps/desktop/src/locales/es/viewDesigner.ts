import type { Translation } from '@db/i18n';
import type { viewDesigner as en } from '../en/viewDesigner';

export const viewDesigner = {
  unsupported: 'Las vistas aún no son compatibles con esta base de datos.',
  noun: { view: 'vista', materialized: 'vista materializada' },
  kind: { view: 'Vista', materialized: 'Vista materializada' },
  new: 'Nueva {noun}',
  existing: '{kind} · las ediciones quedan en Cambios pendientes',
  writeSelect: 'Escribe el SELECT y luego créala',
  query: 'Consulta',
  creating: 'Creando…',
  create: 'Crear {noun}',
  stageChanges: 'Preparar cambios',
  pending: 'Pendiente: {title}. El formulario muestra la definición actual.',
  review: 'Revisar',
  name: 'Nombre',
  materializedHint: 'Guarda el resultado; actualízala con REFRESH MATERIALIZED VIEW.',
  withDataHint: 'La llena ahora. Desactivado, se crea vacía (WITH NO DATA).',
  recreate: 'Eliminar y recrear',
  recreateHint:
    'Necesario para quitar, renombrar o cambiar el tipo de columnas. Falla si otros objetos dependen de la vista.',
  comment: 'Comentario',
  commentPlaceholder: 'Qué muestra',
  checkOptionHint: 'Rechaza inserciones y actualizaciones que la propia vista no devolvería.',
  definition: 'Definición (SELECT)',
  definitionLabel: 'Definición de la vista',
  sqlPreview: 'Vista previa del SQL',
  queryTitle: 'Consulta · {name}',
  noChanges: 'No hay cambios que aplicar.',
  createdView: 'Vista {name} creada',
  createdMaterialized: 'Vista materializada {name} creada',
  createFailed: 'No se pudo crear {noun}',
  staged: {
    recreate: 'Recrear {noun} {name}',
    rename: 'Renombrar {noun} {name} a {target}',
    edit: 'Editar {noun} {name}',
  },
} satisfies Translation<typeof en>;
