/** Lists longer than this mount only the rows near the ones on screen. */
export const WINDOWED_FROM = 60;
const OVERSCAN = 10;

interface SearchableOption {
  value: string;
  label: string;
  searchText?: string;
}

export function matchingOptions<O extends SearchableOption>(options: O[], query: string): O[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return options;
  return options.filter(({ value, label, searchText }) =>
    (searchText === undefined ? [label, value] : [searchText]).some((text) => text.toLowerCase().includes(needle))
  );
}

/** Headings are as tall as options, so a row's place follows from its position alone. */
export type SelectRow = { index: number } | { heading: string };

export function groupedRows(options: readonly { group?: string }[]): SelectRow[] {
  const rows: SelectRow[] = [];
  options.forEach(({ group }, index) => {
    if (group && group !== options[index - 1]?.group) rows.push({ heading: group });
    rows.push({ index });
  });
  return rows;
}

interface ListViewport {
  scrollTop: number;
  viewportHeight: number;
  rowHeight: number;
}

/** Half-open range of the rows to mount. */
export function rowsInView({
  scrollTop,
  viewportHeight,
  rowHeight,
  rowCount,
}: ListViewport & { rowCount: number }): { start: number; end: number } {
  const end = Math.min(rowCount, Math.ceil((scrollTop + viewportHeight) / rowHeight) + OVERSCAN);
  return { start: Math.min(end, Math.max(0, Math.floor(scrollTop / rowHeight) - OVERSCAN)), end };
}

export function scrollTopToReveal(row: number, { scrollTop, viewportHeight, rowHeight }: ListViewport): number {
  const top = row * rowHeight;
  return Math.min(top, Math.max(scrollTop, top + rowHeight - viewportHeight));
}

/**
 * Position of the highlighted option, or -1. The highlight is kept as a value, since options can
 * arrive while the list is open. During a search, no value means the first match.
 */
export function highlightedIndex(options: readonly { value: string }[], value: string | null, query: string): number {
  const index = options.findIndex((option) => option.value === value);
  return index === -1 && query.trim() && options.length > 0 ? 0 : index;
}

/** Where an arrow key moves the highlight, from -1 when nothing is highlighted. */
export function highlightTarget(key: string, index: number, count: number): number | null {
  if (count === 0) return null;
  if (key === 'ArrowDown') return Math.min(count - 1, index + 1);
  if (key === 'ArrowUp') return Math.max(0, index - 1);
  return null;
}
