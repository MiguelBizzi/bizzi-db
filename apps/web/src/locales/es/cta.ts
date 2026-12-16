import type { Translation } from '@db/i18n';
import type { cta as en } from '../en/cta';

export const cta = {
  title: 'Es gratis.',
  emphasis: 'Totalmente gratis.',
  body: 'Descarga Bizzi DB desde GitHub Releases. Sin cuenta, sin suscripción, sin condiciones ocultas: gratis para siempre. Rust para la sesión. Tauri para la ventana.',
  enjoying: '¿Te está gustando Bizzi DB?',
  platforms: {
    macos: 'DMG universal',
    windows: 'Instalador x64',
    linux: '.deb · AppImage',
  },
  requirements: {
    macos: 'macOS 12+ (Apple Silicon e Intel)',
    windows: 'Windows 10+ (x64)',
    linux: 'Linux x86_64 (.deb, AppImage)',
  },
} satisfies Translation<typeof en>;
