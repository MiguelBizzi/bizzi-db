import type { Translation } from '@db/i18n';
import type { palette as en } from '../en/palette';

export const palette = {
  dialog: 'Paleta de comandos',
  close: 'Fechar paleta de comandos',
  placeholder: 'Busque tabelas e consultas SQL ou vá direto a uma ação… ({shortcut})',
  sections: {
    quick: 'Ações rápidas',
    tables: 'Tabelas e views ({count})',
    functions: 'Funções ({count})',
    queries: 'Consultas salvas ({count})',
  },
  actions: {
    newQuery: 'Abrir nova aba de consulta SQL',
    newView: 'Criar nova view',
    newFunction: 'Criar nova função',
    newBucket: 'Criar novo bucket de armazenamento',
    toggleSidebar: 'Alternar barra lateral',
    erd: 'Abrir diagrama visual interativo do schema (ERD)',
    platform: 'Abrir a visão geral do projeto',
    dashboard: 'Abrir o painel do Supabase no navegador',
    metrics: 'Métricas do banco de dados',
    pending: 'Revisar alterações pendentes',
    activity: 'Abrir o log de atividade em tempo real',
    settings: 'Abrir Configurações',
    themes: 'Abrir Temas',
    newTheme: 'Criar novo tema',
    toggleTheme: 'Alternar entre claro e escuro',
    textLarger: 'Aumentar tamanho do texto',
    textSmaller: 'Diminuir tamanho do texto',
    textReset: 'Restaurar tamanho do texto',
  },
  rows: { zero: 'Nenhuma linha', one: '{amount} linha', other: '{amount} linhas' },
  empty: 'Nenhuma tabela, função, consulta ou comando encontrado.',
  hints: '↑↓ navegar • Enter selecionar • Esc fechar • {shortcut} alternar',
  activeDb: 'Banco ativo: {name}',
  noDb: 'nenhum',
} satisfies Translation<typeof en>;
