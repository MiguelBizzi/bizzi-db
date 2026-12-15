import type { Translation } from '@db/i18n';
import type { activity as en } from '../en/activity';

export const activity = {
  title: 'Fluxo de auditoria de atividade do banco ({amount})',
  empty: 'Nenhuma atividade de consulta registrada ainda.',
  duration: 'Duração: {ms}ms',
  rowsAffected: 'Linhas afetadas: {rows}',
} satisfies Translation<typeof en>;
