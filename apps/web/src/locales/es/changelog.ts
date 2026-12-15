import type { Translation } from '@db/i18n';
import type { changelog as en } from '../en/changelog';

export const changelog = {
  title: 'Mejor con cada versión',
  intro:
    'Bizzi DB se actualiza con frecuencia. Aquí está lo que cambió, en palabras simples, desde la primera versión hasta hoy.',
  currentVersion: 'Versión actual',
  since: 'Desde {date}',
  allReleases: 'todas las versiones en GitHub',
  latest: 'Última',
  pending: 'Recién lanzada. Las notas de esta versión están en camino.',
  seeRelease: 'Ver la versión',
  nextRelease: 'Próxima versión',
  unreleased: 'Integrada, todavía sin publicar',
  showEarlier: 'Mostrar versiones anteriores',
  more: '{count} más',
  kinds: {
    new: 'nuevo',
    better: 'mejorado',
    fixed: 'corregido',
  },
  chips: {
    new: { one: '{count} nuevo', other: '{count} nuevos' },
    better: { one: '{count} mejorado', other: '{count} mejorados' },
    fixed: { one: '{count} corregido', other: '{count} corregidos' },
  },
} satisfies Translation<typeof en>;
