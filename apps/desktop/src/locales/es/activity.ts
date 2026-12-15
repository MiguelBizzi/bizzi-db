import type { Translation } from '@db/i18n';
import type { activity as en } from '../en/activity';

export const activity = {
  title: 'Flujo de auditoría de actividad de la base de datos ({amount})',
  empty: 'Aún no hay actividad de consultas registrada.',
  duration: 'Duración: {ms}ms',
  rowsAffected: 'Filas afectadas: {rows}',
} satisfies Translation<typeof en>;
