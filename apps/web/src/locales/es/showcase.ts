import type { Translation } from '@db/i18n';
import type { showcase as en } from '../en/showcase';

export const showcase = {
  kicker: 'Demostración del producto',
  title: 'El mismo espacio de trabajo que la app de escritorio',
  intro:
    'Explorador, pestañas, editor SQL y cuadrícula de tabla: una vista previa de la interfaz de Tauri, no un cliente de bases de datos en el navegador.',
  export: 'Exportar',
  navbar: {
    environment: 'producción',
    search: 'Buscar tablas, consultas, acciones…',
  },
  sidebar: {
    title: 'Explorador de la base de datos',
    filter: 'Filtrar tablas y columnas…',
    tablesAndViews: 'Tablas y vistas ({count})',
    rows: { one: '{count} fila', other: '{count} filas' },
    erd: 'ERD visual interactivo',
  },
  tabs: {
    query: 'Consulta 1',
    erd: 'ERD del esquema',
  },
  grid: {
    search: 'Buscar datos en las filas…',
    filters: 'Filtros (0)',
    hideColumns: 'Ocultar columnas',
    addRow: 'Agregar fila',
    range: 'Mostrando {start}–{end} de {total}',
  },
  sql: {
    run: 'Ejecutar consulta (⌘↵)',
    format: 'Formatear SQL',
    savedQueries: 'Consultas guardadas (0)',
    results: 'Cuadrícula de resultados (3)',
    executedIn: 'Ejecutada en <time>{time}</time>',
  },
  erd: {
    title: 'Diagrama interactivo de entidad-relación (ERD)',
    summary: '{tables} • {relationships}',
    tables: { one: '{count} tabla', other: '{count} tablas' },
    relationships: { one: '{count} relación', other: '{count} relaciones' },
    find: 'Buscar tabla o columna…',
    rows: '{count} filas',
    viewData: 'Ver datos',
    editSchema: 'Editar esquema',
  },
} satisfies Translation<typeof en>;
