import type { Translation } from '@db/i18n';
import type { databases as en } from '../en/databases';

export const databases = {
  kicker: 'Bancos de dados compatíveis',
  title: 'Um só espaço de trabalho, todos os bancos que você usa',
  intro:
    'Escolha PostgreSQL, MySQL ou SQL Server ao adicionar uma conexão. A grade, o editor SQL, o ERD e o designer de schema funcionam do mesmo jeito nos três.',
  allEngines: 'Todos os bancos',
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
  capabilities: {
    tableGrid: 'Grade de tabela com alterações pendentes',
    sqlEditor: 'Editor SQL com exportação',
    sslModes: 'Modos SSL',
  },
} satisfies Translation<typeof en>;
