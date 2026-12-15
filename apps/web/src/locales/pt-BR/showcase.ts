import type { Translation } from '@db/i18n';
import type { showcase as en } from '../en/showcase';

export const showcase = {
  kicker: 'Demonstração do produto',
  title: 'O mesmo espaço de trabalho do app desktop',
  intro:
    'Explorador, abas, editor SQL e grade de tabela: uma prévia da interface do Tauri, não um cliente de banco de dados no navegador.',
  export: 'Exportar',
  navbar: {
    environment: 'produção',
    search: 'Buscar tabelas, consultas, ações…',
  },
  sidebar: {
    title: 'Explorador do banco',
    filter: 'Filtrar tabelas e colunas…',
    tablesAndViews: 'Tabelas e views ({count})',
    rows: { one: '{count} linha', other: '{count} linhas' },
    erd: 'ERD visual interativo',
  },
  tabs: {
    query: 'Consulta 1',
    erd: 'ERD do schema',
  },
  grid: {
    search: 'Buscar dados nas linhas…',
    filters: 'Filtros (0)',
    hideColumns: 'Ocultar colunas',
    addRow: 'Adicionar linha',
    range: 'Mostrando {start}–{end} de {total}',
  },
  sql: {
    run: 'Executar consulta (⌘↵)',
    format: 'Formatar SQL',
    savedQueries: 'Consultas salvas (0)',
    results: 'Grade de resultados (3)',
    executedIn: 'Executada em <time>{time}</time>',
  },
  erd: {
    title: 'Diagrama interativo de entidade-relacionamento (ERD)',
    summary: '{tables} • {relationships}',
    tables: { one: '{count} tabela', other: '{count} tabelas' },
    relationships: { one: '{count} relacionamento', other: '{count} relacionamentos' },
    find: 'Buscar tabela ou coluna…',
    rows: '{count} lin.',
    viewData: 'Ver dados',
    editSchema: 'Editar schema',
  },
} satisfies Translation<typeof en>;
