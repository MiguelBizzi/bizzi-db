import type { Translation } from '@db/i18n';
import type { architecture as en } from '../en/architecture';

export const architecture = {
  title: 'Por que Rust e Tauri',
  intro:
    'O cliente desktop é uma interface fina sobre uma sessão em Rust. O Tauri 2 hospeda essa interface em uma janela nativa em vez de embutir o Chromium.',
  layers: {
    window: 'Janela',
    session: 'Sessão',
    machine: 'Máquina',
  },
  session: {
    title: 'O Rust cuida da sessão',
    body: 'Os adaptadores de PostgreSQL, MySQL, SQL Server, MongoDB e Supabase, a validação de conexão, o escape de identificadores e o túnel SSH ficam em Rust. A interface só chama esses comandos; ela não conversa com o seu banco diretamente.',
  },
  window: {
    title: 'Tauri 2 em vez de Electron',
    body: 'A camada desktop é o Tauri 2. Você tem uma janela nativa e a WebView do sistema. As atualizações vêm do GitHub Releases e têm a assinatura verificada antes de instalar.',
  },
  machine: {
    title: 'Os segredos ficam na máquina',
    body: 'Ative as chaves do sistema (Acesso às Chaves no macOS, Gerenciador de Credenciais do Windows ou o chaveiro do Secret Service no Linux) ou mantenha um arquivo local de segredos. Os metadados dos perfis ficam em SQLite, no diretório de dados do app.',
  },
} satisfies Translation<typeof en>;
