import type { Translation } from '@db/i18n';
import type { architecture as en } from '../en/architecture';

export const architecture = {
  title: 'Por qué Rust y Tauri',
  intro:
    'El cliente de escritorio es una interfaz delgada sobre una sesión en Rust. Tauri 2 aloja esa interfaz en una ventana nativa en lugar de incluir Chromium.',
  layers: {
    window: 'Ventana',
    session: 'Sesión',
    machine: 'Máquina',
  },
  session: {
    title: 'Rust se encarga de la sesión',
    body: 'Los adaptadores de PostgreSQL, MySQL, SQL Server, MongoDB y Supabase, la validación de conexiones, el escape de identificadores y el túnel SSH viven en Rust. La interfaz invoca esos comandos; no habla directamente con tu base de datos.',
  },
  window: {
    title: 'Tauri 2 en lugar de Electron',
    body: 'La ventana de escritorio es Tauri 2. Obtienes una ventana nativa y la WebView del sistema. Las actualizaciones llegan desde GitHub Releases y se verifica su firma antes de instalarse.',
  },
  machine: {
    title: 'Los secretos se quedan en tu máquina',
    body: 'Activa el llavero del sistema (Llavero de macOS, Administrador de credenciales de Windows o el llavero de Secret Service en Linux) o conserva un archivo local de secretos. Los metadatos de los perfiles están en SQLite, en el directorio de datos de la app.',
  },
} satisfies Translation<typeof en>;
