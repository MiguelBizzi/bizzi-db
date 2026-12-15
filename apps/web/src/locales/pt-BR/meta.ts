import type { Translation } from '@db/i18n';
import type { meta as en } from '../en/meta';

export const meta = {
  title: 'Bizzi DB — Cliente nativo para PostgreSQL, MySQL e SQL Server, feito com Rust e Tauri',
  description:
    'Um cliente desktop local-first para PostgreSQL, MySQL e SQL Server. Conexões, consultas e SSH rodam em Rust. A interface é Tauri 2: uma WebView do sistema, não Electron.',
} satisfies Translation<typeof en>;
