import type { Translation } from '@db/i18n';
import type { palette as en } from '../en/palette';

export const palette = {
  dialog: 'Paleta de comandos',
  close: 'Cerrar paleta de comandos',
  placeholder: 'Busca tablas y consultas SQL o salta directo a una acción… ({shortcut})',
  sections: {
    quick: 'Comandos rápidos del espacio de trabajo',
    tables: 'Tablas y vistas ({count})',
    functions: 'Funciones ({count})',
    queries: 'Consultas guardadas ({count})',
  },
  actions: {
    newQuery: 'Abrir nueva pestaña de consulta SQL',
    newView: 'Crear nueva vista',
    newFunction: 'Crear nueva función',
    newBucket: 'Crear nuevo bucket de almacenamiento',
    toggleSidebar: 'Mostrar u ocultar barra lateral',
    erd: 'Abrir diagrama visual interactivo del esquema (ERD)',
    platform: 'Abrir el resumen del proyecto',
    dashboard: 'Abrir el panel de Supabase en el navegador',
    metrics: 'Métricas de la base de datos',
    pending: 'Revisar cambios pendientes',
    activity: 'Abrir el registro de actividad en tiempo real',
    settings: 'Abrir Configuración',
    themes: 'Abrir Temas',
    newTheme: 'Crear tema nuevo',
    toggleTheme: 'Alternar entre claro y oscuro',
    textLarger: 'Aumentar tamaño del texto',
    textSmaller: 'Reducir tamaño del texto',
    textReset: 'Restablecer tamaño del texto',
  },
  rows: { one: '{amount} fila', other: '{amount} filas' },
  empty: 'No se encontraron tablas, funciones, consultas ni comandos.',
  hints: '↑↓ navegar • Enter seleccionar • Esc cerrar • {shortcut} alternar',
  activeDb: 'Base activa: {name}',
  noDb: 'ninguna',
} satisfies Translation<typeof en>;
