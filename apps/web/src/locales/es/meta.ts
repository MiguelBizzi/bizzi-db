import type { Translation } from '@db/i18n';
import type { meta as en } from '../en/meta';

export const meta = {
  title: 'Bizzi DB — Postgres, MySQL, SQL Server, MongoDB y Supabase',
  description:
    'Cliente de escritorio local-first para PostgreSQL, MySQL, SQL Server, MongoDB y Supabase. Conexiones y consultas en Rust. Hecho con Tauri 2, sin Electron.',
} satisfies Translation<typeof en>;
