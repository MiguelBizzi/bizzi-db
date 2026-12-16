import type { Translation } from '@db/i18n';
import type { viewDesigner as en } from '../en/viewDesigner';

export const viewDesigner = {
  unsupported: 'Ainda não há suporte a views para este banco de dados.',
  noun: { view: 'view', materialized: 'view materializada' },
  kind: { view: 'View', materialized: 'View materializada' },
  new: 'Nova {noun}',
  existing: '{kind} · as edições ficam em Alterações pendentes',
  writeSelect: 'Escreva o SELECT e depois crie',
  query: 'Consulta',
  creating: 'Criando…',
  create: 'Criar {noun}',
  stageChanges: 'Preparar alterações',
  pending: 'Pendente: {title}. O formulário mostra a definição atual.',
  review: 'Revisar',
  name: 'Nome',
  materializedHint: 'Armazena o resultado; atualize com REFRESH MATERIALIZED VIEW.',
  withDataHint: 'Preenche agora. Desativado, cria vazia (WITH NO DATA).',
  recreate: 'Excluir e recriar',
  recreateHint:
    'Necessário para remover, renomear ou mudar o tipo de colunas. Falha se outros objetos dependerem da view.',
  comment: 'Comentário',
  commentPlaceholder: 'O que ela mostra',
  checkOptionHint: 'Rejeita inserções e atualizações que a própria view não retornaria.',
  definition: 'Definição (SELECT)',
  definitionLabel: 'Definição da view',
  sqlPreview: 'Prévia do SQL',
  queryTitle: 'Consulta · {name}',
  noChanges: 'Nenhuma alteração a aplicar.',
  createdView: 'View {name} criada',
  createdMaterialized: 'View materializada {name} criada',
  createFailed: 'Não foi possível criar {noun}',
  staged: {
    recreate: 'Recriar {noun} {name}',
    rename: 'Renomear {noun} {name} para {target}',
    edit: 'Editar {noun} {name}',
  },
} satisfies Translation<typeof en>;
