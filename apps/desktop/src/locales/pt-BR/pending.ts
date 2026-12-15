import type { Translation } from '@db/i18n';
import type { pending as en } from '../en/pending';

export const pending = {
  summary: {
    none: 'Nada preparado',
    waiting: {
      one: '{amount} alteração pendente de revisão',
      other: '{amount} alterações pendentes de revisão',
    },
  },
  schemaCommitNotice:
    'As alterações de schema são confirmadas na hora neste servidor e não podem ser desfeitas. As edições de linhas continuam em uma única transação.',
  modeVisual: 'Visual',
  modeQuery: 'Consulta',
  close: 'Fechar alterações pendentes',
  emptyTitle: 'Sem alterações pendentes',
  emptyBody:
    'Edite uma célula, exclua linhas ou altere uma tabela, índice, view ou função. O que estiver preparado aparece aqui até você aprovar ou descartar.',
  fullScript: 'Script completo',
  copyScript: 'Copiar script',
  copySql: 'Copiar SQL',
  schemaChanges: 'Alterações de schema · {count}',
  groups: {
    inserts: 'Inserções · {count}',
    updates: 'Atualizações · {count}',
    deletes: 'Exclusões · {count}',
  },
  newRow: 'Nova linha',
  emptyRow: 'Linha vazia',
  confirmOnce: 'Confirme mais uma vez para aplicar',
  cancelAll: 'Cancelar tudo',
  confirmDiscard: 'Confirmar descarte',
  applying: 'Aplicando…',
  confirmCount: 'Confirmar {count}',
  approveAll: 'Aprovar tudo ({count})',
  discardTitle: 'Descartar esta alteração',
  clickAgain: 'Clique novamente para aplicar',
  approveTitle: 'Aprovar esta alteração',
  confirm: 'Confirmar',
  approve: 'Aprovar',
  runsOutside: 'Executa fora de uma transação, depois das outras alterações.',
  objects: {
    function: 'Função',
    procedure: 'Procedure',
    validation: 'Validação',
  },
  badge: {
    insert: 'inserir',
    update: 'atualizar',
    delete: 'excluir',
    truncate: 'esvaziar',
    drop: 'excluir',
    add: 'adicionar',
    alter: 'alterar',
    replace: 'substituir',
    recreate: 'recriar',
  },
} satisfies Translation<typeof en>;
