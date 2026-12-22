import type { Translation } from '@db/i18n';
import type { meta as en } from '../en/meta';

export const meta = {
  title: 'Bizzi DB — Postgres, MySQL, SQL Server, MongoDB e Supabase',
  description:
    'Cliente desktop local-first para PostgreSQL, MySQL, SQL Server, MongoDB e Supabase. Conexões e consultas rodam em Rust. Feito com Tauri 2, não Electron.',
} satisfies Translation<typeof en>;
