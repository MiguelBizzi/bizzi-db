import type { Translation } from '@db/i18n';
import type { metrics as en } from '../en/metrics';

export const metrics = {
  title: 'Métricas de la base de datos',
  snapshot: 'Datos de {name} ({dialect}) de la última carga del esquema',
  notReported: 'No informado',
  activeConnections: 'Conexiones activas',
  totalStorage: 'Almacenamiento total de la base de datos',
  tablesAndViews: {
    one: '{amount} tabla y vista',
    other: '{amount} tablas y vistas',
  },
  storage: {
    title: 'Distribución del almacenamiento',
    headline: {
      one: 'La tabla más grande usa {percent}% de {size}',
      other: 'Las {amount} tablas más grandes usan {percent}% de {size}',
    },
    none: 'No hay datos de almacenamiento disponibles',
    withoutSize: {
      one: '{amount} sin datos de tamaño',
      other: '{amount} sin datos de tamaño',
    },
    shareLabel: 'Proporción del almacenamiento total que ocupan las tablas más grandes',
    rowTitle: '{name} · {size} · {percent}% del total',
    segmentTitle: '{name} · {size} · {percent}',
    otherTitle: 'Todas las demás tablas · {size}',
    search: {
      one: 'Buscar en {amount} tabla…',
      other: 'Buscar en {amount} tablas…',
    },
    noMatches: 'Ninguna tabla coincide con “{query}”',
    other: {
      one: 'Otras ({amount} tabla)',
      other: 'Otras ({amount} tablas)',
    },
    showingLargest: {
      one: 'Mostrando la tabla más grande; las demás se agrupan en Otras.',
      other: 'Mostrando las {amount} tablas más grandes; las más pequeñas se agrupan en Otras.',
    },
    allShown: {
      one: 'Se muestra la única tabla',
      other: 'Mostrando las {amount} tablas',
    },
    unknownSize: {
      one: '{amount} tabla o vista sin datos de tamaño',
      other: '{amount} tablas o vistas sin datos de tamaño',
    },
  },
} satisfies Translation<typeof en>;
