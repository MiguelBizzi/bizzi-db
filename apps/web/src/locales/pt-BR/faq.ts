import type { Translation } from '@db/i18n';
import type { faq as en } from '../en/faq';

export const faq = {
  title: 'Perguntas frequentes',
  databases: {
    q: 'Quais bancos de dados o Bizzi DB suporta?',
    a: 'PostgreSQL, MySQL, SQL Server (2017 ou posterior, login SQL), MongoDB e Supabase. Cada um roda em um adaptador nativo em Rust, e o do Supabase é construído sobre o do PostgreSQL. Os bancos SQL compartilham a grade, o editor SQL, o ERD e o designer de schema; o MongoDB abre coleções na mesma grade e aceita comandos do shell na aba de consulta. Escolha o banco ao adicionar uma conexão.',
  },
  passwords: {
    q: 'Onde ficam as senhas das conexões?',
    a: 'Na sua máquina. Ative as chaves do sistema em Configurações ou salve os segredos em um arquivo local no diretório de dados do app. Nada é enviado para fora.',
  },
  offline: {
    q: 'Funciona offline?',
    a: 'Sim. O app desktop não precisa de internet para se conectar a instâncias locais ou privadas de PostgreSQL, MySQL, SQL Server e MongoDB, nem a um Supabase rodando localmente. O app procura atualizações no GitHub Releases ao abrir e a cada seis horas, e não incomoda quando não há conexão.',
  },
  ssh: {
    q: 'Posso me conectar por SSH?',
    a: 'Sim. Uma conexão pode abrir um túnel SSH com senha ou chave privada. O túnel alcança um único host, por isso não funciona com endereços mongodb+srv nem com conexões MongoDB que listam vários hosts. Os modos SSL são configurados por perfil.',
  },
  install: {
    q: 'Como instalar o Bizzi DB?',
    a: 'Baixe o DMG universal para macOS, o instalador x64 para Windows ou o .deb ou AppImage para Linux x86_64 na última versão do GitHub Releases. No Windows, o instalador ainda não tem assinatura de código, então na primeira vez o SmartScreen mostra "O Windows protegeu o computador": clique em Mais informações e depois em Executar assim mesmo. As atualizações seguintes são instaladas de dentro do app e verificadas antes de rodar.',
  },
  why: {
    q: 'Por que Rust e Tauri?',
    a: 'O Rust cuida da sessão com o banco, do SSH e da validação, para que o tratamento das conexões fique fora da thread da interface. O Tauri 2 envolve isso em uma janela nativa com a WebView do sistema, em vez de embarcar o Chromium.',
  },
  openSource: {
    q: 'O Bizzi DB é grátis e open source?',
    a: 'Sim. Ele é distribuído sob a licença MIT e o código está no GitHub. Todos os recursos estão no download gratuito. Não há edição paga, conta nem período de teste.',
  },
  production: {
    q: 'É seguro usar em um banco de produção?',
    a: 'Edições de células, exclusões e mudanças em colunas ficam em Alterações pendentes, onde você as revisa antes de aplicar. Linhas novas e objetos novos, como um índice, são criados assim que você confirma. As instruções que você mesmo executa no editor SQL rodam como foram escritas, como em qualquer cliente. Para mais segurança, use uma conexão com um usuário somente leitura.',
  },
  supabase: {
    q: 'Posso me conectar ao Supabase por um app desktop?',
    a: 'Sim. Escolha Supabase e cole a string de conexão do pooler de sessão ou a de conexão direta do seu projeto. Você pode navegar pelas tabelas, executar SQL e gerenciar as políticas de segurança em nível de linha. Edge Functions, chaves de API e envio de arquivos continuam no painel do Supabase.',
  },
  atlas: {
    q: 'Funciona com o MongoDB Atlas?',
    a: 'Sim. Cole a string de conexão mongodb+srv do Atlas. Você pode navegar pelos documentos e editá-los, executar comandos do shell, gerenciar índices e regras de validação e exportar em JSON, NDJSON ou CSV.',
  },
} satisfies Translation<typeof en>;
