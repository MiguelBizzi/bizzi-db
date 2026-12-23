import type { Translation } from '@db/i18n';
import type { features as en } from '../en/features';

export const features = {
  kicker: 'Qué incluye la v{version}',
  title: 'Explora, consulta y diseña tu base de datos',
  intro:
    'SQL, tablas, esquema y conexiones, para PostgreSQL, MySQL, SQL Server y Supabase, funcionando en tu máquina. MongoDB tiene sus propias vistas de documentos.',
  tableGrid: {
    title: 'Cuadrícula de tabla con cambios pendientes',
    body: 'Explora las filas con búsqueda, filtros y paginación. Edita las celdas directamente en la cuadrícula o elimina filas y revisa el SQL en el panel de cambios pendientes antes de que llegue a tu base de datos. Las filas nuevas se insertan en cuanto las confirmas.',
  },
  sqlEditor: {
    body: 'CodeMirror con resaltado para PostgreSQL, MySQL y T-SQL, autocompletado que conoce el esquema, lint en el margen y sql-formatter. Los resultados se exportan como CSV, JSON, Markdown o SQL.',
  },
  erd: {
    title: 'ERD interactivo',
    body: 'Relaciones de clave foránea a partir del catálogo en vivo. Desplázate, haz zoom, busca, arrastra tablas y exporta un PNG. Abre un nodo directo en su cuadrícula de datos o en el diseñador de esquema.',
  },
  schemaDesigner: {
    body: 'Inspecciona columnas e índices; luego agrega, edita o elimina columnas ejecutando el DDL generado en tu base de datos.',
  },
  ssh: {
    title: 'Túneles SSH y SSL',
    body: 'Conéctate a través de un bastión con contraseña o clave privada. Los modos SSL se validan en Rust, no solo en el formulario.',
  },
  palette: {
    title: 'Paleta de comandos',
    body: '⌘K / Ctrl+K salta a tablas, consultas guardadas, el ERD, las métricas, los cambios pendientes y el registro de actividad sin soltar el teclado.',
  },
} satisfies Translation<typeof en>;
