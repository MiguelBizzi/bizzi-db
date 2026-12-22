import type { Translation } from '@db/i18n';
import type { databases as en } from '../en/databases';

export const databases = {
  kicker: 'Bases de datos compatibles',
  title: 'Un solo espacio de trabajo para cada motor que usas',
  intro:
    'PostgreSQL, MySQL, SQL Server y Supabase comparten un mismo espacio de trabajo: la cuadrícula, el editor SQL, el ERD y el diseñador de esquema funcionan igual en los cuatro. MongoDB, una base de datos de documentos, abre las colecciones en la misma cuadrícula, sin ERD ni diseñador de esquema.',
  allEngines: 'Todos los motores',
  sqlEngines: 'Bases de datos SQL',
  postgres: {
    body: 'Un adaptador nativo con tokio-postgres. Explora esquemas, edita filas y ejecuta SQL en servidores locales o remotos.',
    highlight1: 'Esquemas, tablas, vistas y rutinas',
    highlight2: 'Autocompletado de SQL que conoce el esquema',
    highlight3: 'ERD interactivo a partir del catálogo en vivo',
  },
  mysql: {
    body: 'Un adaptador nativo con mysql_async y el mismo espacio de trabajo. Conéctalo a un servidor MySQL y la cuadrícula, el editor y el diseñador se adaptan.',
    highlight1: 'Bases de datos, tablas, vistas y rutinas',
    highlight2: 'Dialecto MySQL para el DDL generado',
    highlight3: 'ERD interactivo a partir de las claves foráneas',
  },
  sqlserver: {
    body: 'Una sesión TDS nativa para SQL Server 2017 y posteriores. Una base de datos por conexión; esquemas, tablas, vistas y rutinas usan la misma cuadrícula, el mismo editor y el mismo diseñador.',
    highlight1: 'Inicio de sesión SQL con las mismas opciones de TLS y SSH',
    highlight2: 'DDL de T-SQL y lotes GO en los cambios pendientes',
    highlight3: 'Pega sqlserver:// o mssql:// para completar el formulario',
  },
  supabase: {
    body: 'Un tipo de base de datos propio, construido sobre el adaptador de PostgreSQL. La barra lateral muestra tus esquemas por defecto y etiqueta los de la plataforma. Edge Functions, claves de API y subida de archivos siguen en el panel de Supabase.',
    highlight1: 'Pega una cadena del pooler de sesión o de conexión directa',
    highlight2: 'Seguridad a nivel de fila y políticas, revisadas antes de aplicar',
    highlight3: 'Resumen del proyecto con Auth, Storage, Realtime y seguridad',
  },
  mongodb: {
    body: 'Un adaptador nativo con el driver oficial de MongoDB para Rust. Explora las colecciones en la cuadrícula o como JSON y ejecuta comandos del shell en una pestaña de consulta. No hay ERD ni diseñador de esquema para documentos.',
    highlight1: 'Pega una cadena mongodb:// o mongodb+srv://, incluida la de Atlas',
    highlight2: 'Las ediciones y eliminaciones de documentos esperan en los cambios pendientes',
    highlight3: 'Índices, reglas de validación y exportación a JSON, NDJSON o CSV',
  },
  capabilities: {
    tableGrid: 'Cuadrícula de tabla con cambios pendientes',
    sqlEditor: 'Editor SQL con exportación',
    export: 'Exportación de datos',
    sslModes: 'Modos SSL',
  },
} satisfies Translation<typeof en>;
