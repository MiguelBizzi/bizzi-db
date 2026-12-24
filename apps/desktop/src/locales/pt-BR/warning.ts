import type { Translation } from '@db/i18n';
import type { warning as en } from '../en/warning';

export const warning = {
  title: 'Executar isto em produção?',
  updateAll: 'UPDATE sem WHERE pode alterar todas as linhas.',
  deleteAll: 'DELETE sem WHERE pode apagar todas as linhas.',
  updateAllDocuments: 'Um filtro vazio altera todos os documentos.',
  deleteAllDocuments: 'Um filtro vazio apaga todos os documentos.',
  truncate: 'TRUNCATE apaga todas as linhas.',
  drop: 'DROP exclui {name} definitivamente.',
  dropUnnamed: 'Este DROP não pode ser desfeito.',
  destructiveAlter: 'Este ALTER pode perder dados.',
  mayHaveMore: 'Só os primeiros {count} comandos estão listados. Pode haver mais.',
  code: 'Comandos que exigem atenção',
  run: 'Executar mesmo assim',
  turnOff: 'Você pode desativar este aviso em <link>Configurações > Segurança</link>.',
  connectionChanged: 'A conexão mudou, então nada foi executado.',
} satisfies Translation<typeof en>;
