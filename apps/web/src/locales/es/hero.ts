import type { Translation } from '@db/i18n';
import type { hero as en } from '../en/hero';

export const hero = {
  iconAlt: 'Ícono de la aplicación {name}',
  stack: 'Postgres · MySQL · SQL Server · MongoDB · Supabase · Rust · Tauri 2',
  titleLead: 'Un cliente de bases de datos moderno y minimalista,',
  titleAccent: 'pensado para la velocidad.',
  subtitle:
    'Un espacio de trabajo tranquilo y sin distracciones para PostgreSQL, MySQL, SQL Server, MongoDB y Supabase. Rust se encarga de la sesión. Tauri mantiene ligera la ventana: abre rápido y consulta rápido.',
  installers:
    'Instaladores desde GitHub Releases · DMG universal para macOS · instalador x64 para Windows · .deb y AppImage para Linux',
} satisfies Translation<typeof en>;
