import type { Translation } from '@db/i18n';
import type { pillars as en } from '../en/pillars';

export const pillars = {
  kicker: 'Princípios',
  title: 'Uma ferramenta de banco de dados nativa',
  intro: 'Rust para a sessão. Tauri para a janela. A interface não atrapalha o acesso aos seus dados.',
  native: {
    title: 'Nativo com Tauri, não Electron',
    body: 'O Bizzi DB é um app desktop em Tauri 2. A janela é uma WebView do sistema. Pools de conexão, execução de SQL e túneis SSH rodam em Rust, sem um processo Chromium embutido.',
    footnote: 'Núcleo em Rust · janela Tauri 2',
  },
  local: {
    title: 'Local-first, para qualquer banco',
    body: 'As senhas ficam na sua máquina, nas chaves do sistema, se você ativar. O texto das consultas nunca sai do app. Não há conta na nuvem nem telemetria.',
    footnote: 'Chaves do sistema · sem sincronização',
  },
  keyboard: {
    title: 'Espaço de trabalho guiado pelo teclado',
    body: 'Pule entre tabelas e consultas com a paleta de comandos, execute SQL com Mod-Enter e mantenha as edições preparadas até revisar as instruções geradas.',
    footnote: '⌘K / Ctrl+K · Mod-Enter para executar',
  },
} satisfies Translation<typeof en>;
