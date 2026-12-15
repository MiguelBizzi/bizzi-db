import type { Translation } from '@db/i18n';
import type { whatsNew as en } from '../en/whatsNew';

export const whatsNew = {
  badge: 'Novedades',
  closeLabel: 'Cerrar novedades',
  installed: 'Instalada',
  releases: 'Versiones',
  allNotes: 'Todas las notas de la versión en GitHub',
  gotIt: 'Entendido',
  kinds: {
    new: 'Nuevo',
    better: 'Mejorado',
    fixed: 'Corregido',
  },
  chips: {
    new: { one: '<b>{amount}</b> nuevo', other: '<b>{amount}</b> nuevos' },
    better: { one: '<b>{amount}</b> mejorado', other: '<b>{amount}</b> mejorados' },
    fixed: { one: '<b>{amount}</b> corregido', other: '<b>{amount}</b> corregidos' },
  },
  subtitle: {
    sinceMany: 'Todo desde la v{since}, en {releases} versiones.',
    upToDate: 'Estás al día desde la v{since}.',
    all: 'Todas las versiones hasta ahora, {releases} en total.',
  },
} satisfies Translation<typeof en>;
