export const metrics = {
  title: 'Database Metrics',
  snapshot: 'Read from {name} ({dialect}) when its schema was last loaded',
  notReported: 'Not reported',
  activeConnections: 'Active Connections',
  totalStorage: 'Total DB Storage',
  tablesAndViews: { one: '{amount} tables & views', other: '{amount} tables & views' },
  storage: {
    title: 'Storage Distribution',
    headline: {
      one: 'Top {amount} table uses {percent}% of {size}',
      other: 'Top {amount} tables use {percent}% of {size}',
    },
    none: 'No storage data available',
    withoutSize: { one: '{amount} without size data', other: '{amount} without size data' },
    shareLabel: 'Top tables share of total storage',
    rowTitle: '{name} · {size} · {percent}% of total',
    segmentTitle: '{name} · {size} · {percent}',
    otherTitle: 'All other tables · {size}',
    search: { one: 'Search {amount} table…', other: 'Search {amount} tables…' },
    noMatches: 'No tables match “{query}”',
    other: { one: 'Other ({amount} table)', other: 'Other ({amount} tables)' },
    showingLargest: {
      one: 'Showing the {amount} largest table; smaller ones are grouped under Other.',
      other: 'Showing the {amount} largest tables; smaller ones are grouped under Other.',
    },
    allShown: { one: 'All {amount} tables shown', other: 'All {amount} tables shown' },
    unknownSize: {
      one: '{amount} table/view without size data',
      other: '{amount} tables/views without size data',
    },
  },
} as const;
