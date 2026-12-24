import type { Translation } from '@db/i18n';
import type { app as en } from '../en/app';

export const app = {
  tab: {
    structure: '{name} (Estrutura)',
    schema: '{name} (Schema)',
    view: '{name} (View)',
    materializedView: '{name} (View materializada)',
    function: '{name} (Função)',
    procedure: '{name} (Procedure)',
    query: 'Consulta · {name}',
    newView: 'Nova view',
    newFunction: 'Nova função',
    newCollection: 'Nova coleção',
    newTable: 'Nova tabela',
    erd: 'ERD do schema',
    platform: 'Visão geral do projeto',
    metrics: 'Métricas do banco de dados',
  },
  loading: 'Carregando o schema do banco de dados…',
  connectingTo: 'Conectando a <name>{name}</name>',
  missing: {
    collection: 'Coleção não encontrada no schema atual.',
    table: 'Tabela não encontrada no schema atual.',
    selectTable: 'Selecione uma tabela para inspecionar o schema dela.',
    routine: 'Esta rotina não existe mais no schema atual.',
    view: 'Esta view não existe mais no schema atual.',
    platform: 'Esta conexão não tem uma visão geral do projeto.',
    closedTab: 'Nenhuma aba fechada para reabrir',
  },
  errors: {
    workspaceLoadFailed: 'Não foi possível carregar o espaço de trabalho',
    tabsNotSaved:
      'As abas que você abrir agora não serão salvas. Volte para suas conexões e escolha Tentar novamente.',
    schemaEmpty: 'A atualização do schema não retornou nenhum schema',
    noConnection: 'Nenhuma conexão aberta.',
    reconnect: 'Reconecte a um banco de dados para aplicar as alterações.',
    connectFailed: 'Não foi possível conectar',
    keychainChangeFailed: 'Não foi possível alterar a configuração das chaves do sistema',
    settingChangeFailed: 'Não foi possível alterar a configuração',
    openLinkFailed: 'Não foi possível abrir o link',
    loadDefinitionFailed: 'Não foi possível carregar a definição',
    refreshSchemaFailed: 'Não foi possível atualizar o schema',
    createCollectionFailed: 'Não foi possível criar a coleção',
    applyChangeFailed: 'Não foi possível aplicar a alteração',
    applyChangesFailed: 'Não foi possível aplicar as alterações',
    viewHasNoIndexes: 'Uma view não tem índices próprios. Abra uma coleção para adicionar um.',
    indexesOnTables: 'Índices são adicionados a tabelas. Abra uma tabela para adicionar um.',
  },
  toast: {
    collectionCreated: 'Coleção {name} criada',
    tableCreated: 'Tabela {name} criada',
    connectionUpdated: 'Conexão atualizada',
    connectionUpdatedElsewhere:
      'Conexão atualizada. O que está aberto continua no banco de dados anterior até você escolher Reconectar.',
    signatureCopied: 'Assinatura copiada',
    viewDefinitionCopied: 'Definição da view copiada',
    tableSchemaCopied: 'Schema da tabela copiado',
    staged: 'Preparado: {title}. Revise em Alterações pendentes.',
    stagedUpdated: 'Alteração preparada atualizada: {title}. Revise em Alterações pendentes.',
    accessChangesRemoved: {
      one: '{changes} alteração de acesso preparada para {name} também foi removida.',
      other: '{changes} alterações de acesso preparadas para {name} também foram removidas.',
    },
  },
  pending: {
    discarded: 'Alteração descartada',
    discardedMany: { one: '{changes} alteração descartada', other: '{changes} alterações descartadas' },
    discardedOnMove: {
      one: '{changes} alteração preparada descartada: esta conexão agora aponta para outro banco de dados',
      other: '{changes} alterações preparadas descartadas: esta conexão agora aponta para outro banco de dados',
    },
    stopped:
      'Aplicadas: {applied}. Não enviadas: {unsent}, porque a conexão foi fechada ou reconectada nesse meio-tempo.',
    appliedBeforeMove: 'Aplicadas: {applied}, antes de a conexão passar para outro banco de dados.',
    appliedBeforeClose: 'Aplicadas: {applied}. A conexão foi fechada ou reconectada nesse meio-tempo.',
  },
  tableLoad: {
    failed: 'Não foi possível carregar esta tabela',
    retry: 'Tentar novamente',
  },
  staged: {
    deleteView: 'Excluir {noun} {name}',
  },
} satisfies Translation<typeof en>;
