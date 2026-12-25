import type { Translation } from '@db/i18n';
import type { app as en } from '../en/app';

export const app = {
  tab: {
    structure: '{name} (Estructura)',
    schema: '{name} (Esquema)',
    view: '{name} (Vista)',
    materializedView: '{name} (Vista materializada)',
    function: '{name} (Función)',
    procedure: '{name} (Procedimiento)',
    query: 'Consulta · {name}',
    newView: 'Nueva vista',
    newFunction: 'Nueva función',
    newCollection: 'Nueva colección',
    newTable: 'Nueva tabla',
    erd: 'ERD del esquema',
    platform: 'Resumen del proyecto',
    metrics: 'Métricas de la base de datos',
  },
  loading: 'Cargando el esquema de la base de datos…',
  connectingTo: 'Conectando a <name>{name}</name>',
  missing: {
    collection: 'Colección no encontrada en el esquema actual.',
    table: 'Tabla no encontrada en el esquema actual.',
    selectTable: 'Selecciona una tabla para inspeccionar su esquema.',
    routine: 'Esta rutina ya no existe en el esquema actual.',
    view: 'Esta vista ya no existe en el esquema actual.',
    platform: 'Esta conexión no tiene un resumen del proyecto.',
    closedTab: 'No hay pestañas cerradas para reabrir',
  },
  errors: {
    workspaceLoadFailed: 'No se pudo cargar el espacio de trabajo',
    tabsNotSaved:
      'Las pestañas que abras ahora no se guardarán. Vuelve a tus conexiones y elige Reintentar.',
    schemaEmpty: 'La actualización del esquema no devolvió ningún esquema',
    noConnection: 'No hay ninguna conexión abierta.',
    reconnect: 'Vuelve a conectarte a una base de datos para aplicar los cambios.',
    connectFailed: 'No se pudo conectar',
    keychainChangeFailed: 'No se pudo cambiar la configuración del llavero del sistema',
    settingChangeFailed: 'No se pudo cambiar el ajuste',
    openLinkFailed: 'No se pudo abrir el enlace',
    loadDefinitionFailed: 'No se pudo cargar la definición',
    refreshSchemaFailed: 'No se pudo actualizar el esquema',
    createCollectionFailed: 'No se pudo crear la colección',
    applyChangeFailed: 'No se pudo aplicar el cambio',
    applyChangesFailed: 'No se pudieron aplicar los cambios',
    viewHasNoIndexes: 'Una vista no tiene índices propios. Abre una colección para agregar uno.',
    indexesOnTables: 'Los índices se agregan a las tablas. Abre una tabla para agregar uno.',
  },
  toast: {
    collectionCreated: 'Colección {name} creada',
    tableCreated: 'Tabla {name} creada',
    connectionUpdated: 'Conexión actualizada',
    connectionUpdatedElsewhere:
      'Conexión actualizada. Lo que está abierto sigue en la base de datos anterior hasta que elijas Reconectar.',
    signatureCopied: 'Firma copiada',
    viewDefinitionCopied: 'Definición de la vista copiada',
    tableSchemaCopied: 'Esquema de la tabla copiado',
    staged: 'Preparado: {title}. Revísalo en Cambios pendientes.',
    stagedUpdated: 'Cambio preparado actualizado: {title}. Revísalo en Cambios pendientes.',
    accessChangesRemoved: {
      one: 'También se quitó {changes} cambio de acceso preparado para {name}.',
      other: 'También se quitaron {changes} cambios de acceso preparados para {name}.',
    },
  },
  pending: {
    discarded: 'Cambio descartado',
    discardedMany: { one: '{changes} cambio descartado', other: '{changes} cambios descartados' },
    discardedOnMove: {
      one: '{changes} cambio preparado descartado: esta conexión ahora apunta a otra base de datos',
      other: '{changes} cambios preparados descartados: esta conexión ahora apunta a otra base de datos',
    },
    stopped:
      'Aplicados: {applied}. No enviados: {unsent}, porque la conexión se cerró o se reconectó mientras tanto.',
    appliedBeforeMove: 'Aplicados: {applied}, antes de que la conexión pasara a otra base de datos.',
    appliedBeforeClose: 'Aplicados: {applied}. La conexión se cerró o se reconectó mientras tanto.',
  },
  tableLoad: {
    failed: 'No se pudo cargar esta tabla',
    retry: 'Reintentar',
  },
  staged: {
    deleteView: 'Eliminar {noun} {name}',
  },
} satisfies Translation<typeof en>;
