import type { Translation } from '@db/i18n';
import type { meta as en } from '../en/meta';

export const meta = {
  title: 'Bizzi DB: cliente gratis de Postgres, MySQL y SQL Server',
  description:
    'Cliente de bases de datos gratis y open source para PostgreSQL, MySQL, SQL Server, MongoDB y Supabase en macOS, Windows y Linux. Núcleo en Rust.',
} satisfies Translation<typeof en>;
