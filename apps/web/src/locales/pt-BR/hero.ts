import type { Translation } from '@db/i18n';
import type { hero as en } from '../en/hero';

export const hero = {
  iconAlt: 'Ícone do aplicativo {name}',
  stack: 'Postgres · MySQL · SQL Server · MongoDB · Supabase · Rust · Tauri 2',
  titleLead: 'Um cliente de banco de dados moderno e minimalista,',
  titleAccent: 'feito para a velocidade.',
  subtitle:
    'Um espaço de trabalho gratuito e open source para PostgreSQL, MySQL, SQL Server, MongoDB e Supabase. O Rust cuida da sessão. O Tauri mantém a interface leve: abre rápido, consulta rápido.',
  installers:
    'Instaladores do GitHub Releases · DMG universal para macOS · instalador x64 para Windows · .deb e AppImage para Linux',
} satisfies Translation<typeof en>;
