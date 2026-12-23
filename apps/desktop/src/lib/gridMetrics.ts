import { CODE_SIZE } from './appearance/preferences';

const ROW_HEIGHT = 36;
const DOCUMENT_ROW_HEIGHT = 28;
const TYPE_CHAR_WIDTH = 5.6;
const HEIGHT_PER_PIXEL = 1.5;

export interface GridMetrics {
  fontSize: number;
  /** Fixed row pitch of the grid body. Every cell is pinned to this height. */
  rowHeight: number;
  /** Sticky header row, including its bottom border. */
  headerHeight: number;
  /** Type label width per character, before what `headerWidth` adds above the default code size. */
  typeCharWidth: number;
}

// Whole pixels: a fractional row height would drift from the browser's rounding down the table.
const growth = (codeSize: number) => Math.round((codeSize - CODE_SIZE.default) * HEIGHT_PER_PIXEL);

export function gridMetrics(codeSize: number): GridMetrics {
  const rowHeight = ROW_HEIGHT + growth(codeSize);
  return {
    fontSize: codeSize,
    rowHeight,
    headerHeight: rowHeight + 1,
    typeCharWidth: TYPE_CHAR_WIDTH * (codeSize / CODE_SIZE.default),
  };
}

/** Fixed row pitch of the MongoDB results list. */
export function documentRowHeight(codeSize: number): number {
  return DOCUMENT_ROW_HEIGHT + growth(codeSize);
}
