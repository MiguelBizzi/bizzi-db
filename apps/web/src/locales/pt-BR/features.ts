import type { Translation } from '@db/i18n';
import type { features as en } from '../en/features';

export const features = {
  kicker: 'O que vem na v{version}',
  title: 'O espaço de trabalho que você realmente recebe',
  intro:
    'SQL, tabelas, schema e conexões, para PostgreSQL, MySQL e SQL Server, rodando na sua máquina.',
  tableGrid: {
    title: 'Grade de tabela com alterações pendentes',
    body: 'Navegue pelas linhas com busca, filtros e paginação. Edite células direto na grade, insira ou exclua linhas e revise o SQL no painel de alterações pendentes antes que qualquer coisa chegue ao seu banco.',
  },
  sqlEditor: {
    body: 'CodeMirror com destaque para PostgreSQL, MySQL e T-SQL, autocompletar que conhece o schema, lint na margem e sql-formatter. Os resultados saem em CSV, JSON, Markdown ou SQL.',
  },
  erd: {
    title: 'ERD interativo',
    body: 'Relações de chave estrangeira a partir do catálogo ao vivo. Mova, amplie, busque, arraste tabelas e exporte um PNG. Abra um nó direto na grade de dados ou no designer de schema.',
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
    body: '⌘K / Ctrl+K leva você a tabelas, consultas salvas, ao ERD, às métricas, às alterações pendentes e ao log de atividades sem tirar as mãos do teclado.',
  },
} satisfies Translation<typeof en>;
