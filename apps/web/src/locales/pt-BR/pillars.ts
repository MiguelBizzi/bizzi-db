import type { Translation } from '@db/i18n';
import type { pillars as en } from '../en/pillars';

export const pillars = {
  kicker: 'Design central',
  title: 'Feito como uma ferramenta de banco de dados nativa',
  intro: 'Rust para a sessão. Tauri para a janela. A interface não fica no caminho dos seus dados.',
  native: {
    title: 'Nativo com Tauri, não Electron',
    body: 'O Bizzi DB é um app desktop em Tauri 2. A janela é uma WebView do sistema. Pools de conexão, execução de SQL e túneis SSH rodam em Rust, sem um processo Chromium embutido.',
    footnote: 'Núcleo em Rust · janela Tauri 2',
  },
  local: {
    title: 'Local-first, para qualquer banco',
    body: 'As senhas ficam na sua máquina, nas Chaves do sistema quando você ativa. O texto das consultas nunca sai do app. Não há conta na nuvem nem telemetria.',
    footnote: 'Chaves do sistema · sem sincronização remota',
  },
  keyboard: {
    title: 'Espaço de trabalho guiado pelo teclado',
    body: 'Pule entre tabelas e consultas com a paleta de comandos, execute SQL com Mod-Enter e mantenha as edições em espera até revisar as instruções geradas.',
    footnote: '⌘K / Ctrl+K · Mod-Enter para executar',
  },
} satisfies Translation<typeof en>;
