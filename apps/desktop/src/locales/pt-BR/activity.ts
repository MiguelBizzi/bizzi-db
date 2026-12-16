import type { Translation } from '@db/i18n';
import type { activity as en } from '../en/activity';

export const activity = {
  title: 'Log de atividade ({amount})',
  empty: 'Nenhuma atividade de consulta registrada ainda.',
  duration: 'Duração: {ms}ms',
  rowsAffected: 'Linhas afetadas: {rows}',
} satisfies Translation<typeof en>;
