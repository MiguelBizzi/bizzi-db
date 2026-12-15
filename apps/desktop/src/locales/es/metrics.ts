import type { Translation } from '@db/i18n';
import type { metrics as en } from '../en/metrics';

export const metrics = {
  title: 'Rendimiento de la base de datos y estado del almacenamiento',
  realtime: 'Análisis en tiempo real de {name} ({dialect})',
  status: '🟢 Estado: saludable',
  throughput: 'Rendimiento (QPS)',
  throughputTrend: '↑ +12,4% frente a hace 1 h',
  activeConnections: 'Conexiones activas',
  poolUtilization: 'Uso del pool: 36%',
  cacheHitRatio: 'Tasa de aciertos de caché',
  bufferOptimal: 'Buffer pool óptimo',
  totalStorage: 'Almacenamiento total de la base de datos',
  tablesAndViews: {
    one: '{amount} tabla y vista',
    other: '{amount} tablas y vistas',
  },
  trend: 'Consultas por segundo y latencia',
  last30Minutes: 'Últimos 30 minutos',
  storage: {
    title: 'Distribución del almacenamiento',
    headline: {
      one: 'Top {amount}: la tabla usa {percent}% de {size}',
      other: 'Top {amount}: las tablas usan {percent}% de {size}',
    },
    none: 'No hay datos de almacenamiento disponibles',
    withoutSize: {
      one: '{amount} sin datos de tamaño',
      other: '{amount} sin datos de tamaño',
    },
    shareLabel: 'Participación de las tablas más grandes en el almacenamiento total',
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
      one: 'Mostrando la tabla más grande ({amount}); las más pequeñas se agrupan en Otras.',
      other: 'Mostrando las {amount} tablas más grandes; las más pequeñas se agrupan en Otras.',
    },
    allShown: {
      one: 'Mostrando la única tabla ({amount})',
      other: 'Mostrando las {amount} tablas',
    },
    unknownSize: {
      one: '{amount} tabla o vista sin datos de tamaño',
      other: '{amount} tablas o vistas sin datos de tamaño',
    },
  },
} satisfies Translation<typeof en>;
