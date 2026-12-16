import type { Translation } from '@db/i18n';
import type { cta as en } from '../en/cta';

export const cta = {
  title: 'É de graça.',
  emphasis: 'De graça de verdade.',
  body: 'Baixe o Bizzi DB no GitHub Releases. Sem conta, sem assinatura, sem pegadinha: grátis para sempre. Rust para a sessão. Tauri para a janela.',
  enjoying: 'Gostando do Bizzi DB?',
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
