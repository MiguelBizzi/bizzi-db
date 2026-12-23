import type { Translation } from '@db/i18n';
import type { features as en } from '../en/features';

export const features = {
  kicker: 'O que vem na v{version}',
  title: 'Navegue, consulte e modele seu banco de dados',
  intro:
    'SQL, tabelas, schema e conexões, para PostgreSQL, MySQL, SQL Server e Supabase, rodando na sua máquina. O MongoDB tem as próprias telas de documentos.',
  tableGrid: {
    title: 'Grade de tabela com alterações pendentes',
    body: 'Navegue pelas linhas com busca, filtros e paginação. Edite células direto na grade ou exclua linhas e revise o SQL no painel de alterações pendentes antes que ele chegue ao seu banco. Linhas novas são inseridas assim que você confirma.',
  },
  sqlEditor: {
    body: 'CodeMirror com destaque para PostgreSQL, MySQL e T-SQL, autocompletar que conhece o schema, lint na margem e sql-formatter. Os resultados saem em CSV, JSON, Markdown ou SQL.',
  },
  erd: {
    title: 'ERD interativo',
    body: 'Relações de chave estrangeira a partir do catálogo ao vivo. Navegue, dê zoom, busque, arraste tabelas e exporte um PNG. Abra um nó direto na grade de dados ou no designer de schema.',
  },
  schemaDesigner: {
    body: 'Inspecione colunas e índices e adicione, edite ou exclua colunas executando o DDL gerado no seu banco.',
  },
  ssh: {
    title: 'Túneis SSH e SSL',
    body: 'Conecte-se por um bastion com senha ou chave privada. Os modos SSL são validados em Rust, não só no formulário.',
  },
  palette: {
    title: 'Paleta de comandos',
    body: '⌘K / Ctrl+K leva você a tabelas, consultas salvas, ao ERD, às métricas, às alterações pendentes e ao log de atividade sem tirar as mãos do teclado.',
  },
} satisfies Translation<typeof en>;
