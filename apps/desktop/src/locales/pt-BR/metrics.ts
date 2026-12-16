import type { Translation } from '@db/i18n';
import type { metrics as en } from '../en/metrics';

export const metrics = {
  title: 'Desempenho e armazenamento do banco',
  realtime: 'Análise em tempo real de {name} ({dialect})',
  status: '🟢 Status: saudável',
  throughput: 'Vazão (QPS)',
  throughputTrend: '↑ +{percent} vs. 1 h atrás',
  activeConnections: 'Conexões ativas',
  poolUtilization: 'Uso do pool: 36%',
  cacheHitRatio: 'Taxa de acerto do cache',
  bufferOptimal: 'Buffer pool ideal',
  totalStorage: 'Armazenamento total do banco',
  tablesAndViews: {
    zero: 'Nenhuma tabela ou view',
    one: '{amount} tabela e view',
    other: '{amount} tabelas e views',
  },
  trend: 'Consultas por segundo e latência',
  last30Minutes: 'Últimos 30 minutos',
  storage: {
    title: 'Distribuição do armazenamento',
    headline: {
      one: 'A maior tabela usa {percent}% de {size}',
      other: 'As {amount} maiores tabelas usam {percent}% de {size}',
    },
    none: 'Nenhum dado de armazenamento disponível',
    withoutSize: {
      one: '{amount} sem tamanho disponível',
      other: '{amount} sem tamanho disponível',
    },
    shareLabel: 'Participação das maiores tabelas no armazenamento total',
    rowTitle: '{name} · {size} · {percent}% do total',
    segmentTitle: '{name} · {size} · {percent}',
    otherTitle: 'Todas as outras tabelas · {size}',
    search: {
      zero: 'Buscar tabelas…',
      one: 'Buscar em {amount} tabela…',
      other: 'Buscar em {amount} tabelas…',
    },
    noMatches: 'Nenhuma tabela corresponde a “{query}”',
    other: {
      one: 'Outras ({amount} tabela)',
      other: 'Outras ({amount} tabelas)',
    },
    showingLargest: {
      one: 'Mostrando a maior tabela ({amount}); as menores ficam agrupadas em Outras.',
      other: 'Mostrando as {amount} maiores tabelas; as menores ficam agrupadas em Outras.',
    },
    allShown: {
      one: 'Mostrando a única tabela ({amount})',
      other: 'Mostrando todas as {amount} tabelas',
    },
    unknownSize: {
      one: '{amount} tabela ou view sem tamanho disponível',
      other: '{amount} tabelas ou views sem tamanho disponível',
    },
  },
} satisfies Translation<typeof en>;
