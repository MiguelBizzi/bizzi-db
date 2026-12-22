import type { Translation } from '@db/i18n';
import type { databases as en } from '../en/databases';

export const databases = {
  kicker: 'Bancos de dados compatíveis',
  title: 'Um só espaço de trabalho, todos os bancos que você usa',
  intro:
    'PostgreSQL, MySQL, SQL Server e Supabase dividem o mesmo espaço de trabalho: a grade, o editor SQL, o ERD e o designer de schema funcionam do mesmo jeito nos quatro. O MongoDB, um banco de documentos, abre coleções na mesma grade, sem ERD nem designer de schema.',
  allEngines: 'Todos os bancos',
  sqlEngines: 'Bancos SQL',
  postgres: {
    body: 'Um adaptador nativo com tokio-postgres. Navegue pelos schemas, edite linhas e execute SQL em servidores locais ou remotos.',
    highlight1: 'Schemas, tabelas, views e rotinas',
    highlight2: 'Autocompletar SQL que conhece o schema',
    highlight3: 'ERD interativo gerado do catálogo ao vivo',
  },
  mysql: {
    body: 'Um adaptador nativo com mysql_async e o mesmo espaço de trabalho. Aponte para um servidor MySQL e a grade, o editor e o designer acompanham.',
    highlight1: 'Bancos, tabelas, views e rotinas',
    highlight2: 'Dialeto MySQL para o DDL gerado',
    highlight3: 'ERD interativo a partir das chaves estrangeiras',
  },
  sqlserver: {
    body: 'Uma sessão TDS nativa para o SQL Server 2017 e posteriores. Um banco por conexão; schemas, tabelas, views e rotinas usam a mesma grade, o mesmo editor e o mesmo designer.',
    highlight1: 'Login SQL com as mesmas opções de TLS e SSH',
    highlight2: 'DDL T-SQL e lotes GO nas alterações pendentes',
    highlight3: 'Cole sqlserver:// ou mssql:// para preencher o formulário',
  },
  supabase: {
    body: 'Um tipo de banco próprio, construído sobre o adaptador do PostgreSQL. A barra lateral mostra os seus schemas por padrão e identifica os da plataforma. Edge Functions, chaves de API e envio de arquivos continuam no painel do Supabase.',
    highlight1: 'Cole uma string do pooler de sessão ou de conexão direta',
    highlight2: 'Segurança em nível de linha e políticas, revisadas antes de aplicar',
    highlight3: 'Visão geral do projeto com Auth, Storage, Realtime e segurança',
  },
  mongodb: {
    body: 'Um adaptador nativo com o driver oficial do MongoDB para Rust. Navegue pelas coleções na grade ou em JSON e execute comandos do shell em uma aba de consulta. Não há ERD nem designer de schema para documentos.',
    highlight1: 'Cole uma string mongodb:// ou mongodb+srv://, inclusive do Atlas',
    highlight2: 'Edições e exclusões de documentos esperam nas alterações pendentes',
    highlight3: 'Índices, regras de validação e exportação em JSON, NDJSON ou CSV',
  },
  capabilities: {
    tableGrid: 'Grade de tabela com alterações pendentes',
    sqlEditor: 'Editor SQL com exportação',
    export: 'Exportação de dados',
    sslModes: 'Modos SSL',
  },
} satisfies Translation<typeof en>;
