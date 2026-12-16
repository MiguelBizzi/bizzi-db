import type { Translation } from '@db/i18n';
import type { hero as en } from '../en/hero';

export const hero = {
  iconAlt: 'Ícone do aplicativo {name}',
  stack: 'Postgres · MySQL · SQL Server · Rust · Tauri 2',
  titleLead: 'Um cliente de banco de dados moderno e minimalista,',
  titleAccent: 'feito para a velocidade.',
  subtitle:
    'Um espaço de trabalho calmo e sem distrações para PostgreSQL, MySQL e SQL Server. O Rust cuida da sessão. O Tauri mantém a interface leve: abre rápido, consulta rápido.',
  installers:
    'Instaladores do GitHub Releases · DMG universal para macOS · instalador x64 para Windows · .deb e AppImage para Linux',
} satisfies Translation<typeof en>;
