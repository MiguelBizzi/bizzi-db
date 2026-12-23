import type { Translation } from '@db/i18n';
import type { meta as en } from '../en/meta';

export const meta = {
  title: 'Bizzi DB: cliente grátis de Postgres, MySQL e SQL Server',
  description:
    'Cliente de banco de dados grátis e open source para PostgreSQL, MySQL, SQL Server, MongoDB e Supabase no macOS, Windows e Linux. Núcleo em Rust.',
} satisfies Translation<typeof en>;
