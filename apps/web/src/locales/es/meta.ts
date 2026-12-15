import type { Translation } from '@db/i18n';
import type { meta as en } from '../en/meta';

export const meta = {
  title: 'Bizzi DB — Cliente nativo para PostgreSQL, MySQL y SQL Server, hecho con Rust y Tauri',
  description:
    'Un cliente de escritorio local-first para PostgreSQL, MySQL y SQL Server. Las conexiones, las consultas y SSH se ejecutan en Rust. La interfaz es Tauri 2: una WebView del sistema, no Electron.',
} satisfies Translation<typeof en>;
