import type { ColumnDefinition } from "../types";
import { shortColumnType } from "./columnTypeDisplay";
import { CODE_SIZE } from "./appearance/preferences";
import { gridMetrics } from "./gridMetrics";
import { sqlCellCodec, type CellCodec } from "./cellCodec";

/** 12px on both sides plus the 1px right border. */
export const CELL_PADDING_X = 25;

const FK_BUTTON_WIDTH = 24;
const BADGE_CHROME = 14;
const JSON_BUTTON_CHROME = 34;
/** The longest preview: 24 characters, then "..." when the value goes on. */
const JSON_PREVIEW_CHARS = 27;
const HEADER_ICON_WIDTH = 20;
const HEADER_SORT_WIDTH = 22;
const SAFETY = 2;

const NARROW_ONLY = /^[\u0000-ჿ]*$/;

/**
 * Monospace cells a string occupies: wide (CJK, emoji) characters take two.
 * The grid is monospace, so this is what lets column widths be computed
 * without laying every cell out.
 */
export function cellTextUnits(text: string): number {
  if (NARROW_ONLY.test(text)) return text.length;
  let units = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0xdc00 && code <= 0xdfff) continue; // low surrogate, counted with its pair
    if (
      (code >= 0xd800 && code <= 0xdbff) ||
      (code >= 0x1100 && code <= 0x115f) ||
      (code >= 0x2e80 && code <= 0xa4cf) ||
      (code >= 0xac00 && code <= 0xd7a3) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xfe30 && code <= 0xfe6f) ||
      (code >= 0xff00 && code <= 0xff60) ||
      (code >= 0xffe0 && code <= 0xffe6)
    ) {
      units += 2;
    } else {
      units += 1;
    }
  }
  return units;
}

export interface PendingCellText {
  columnName: string;
  newValue: unknown;
}

export interface ColumnWidthOptions {
  /** Width of one monospace character at the grid's text size. */
  charWidth: number;
  /** From `gridMetrics`. */
  typeCharWidth: number;
  /** Staged edits: their new value can be wider than anything loaded. */
  pending: readonly PendingCellText[];
  codec?: Pick<CellCodec, "display" | "isJson" | "previewsJsonInline">;
}

function valueWidth(
  value: unknown,
  column: ColumnDefinition,
  charWidth: number,
  codec: Pick<CellCodec, "display" | "isJson" | "previewsJsonInline">,
): number {
  // Without inline previews a JSON cell is never stringified just to be measured.
  if (codec.isJson(value, column)) {
    if (codec.previewsJsonInline) {
      return cellTextUnits(codec.display(value, column).text) * charWidth * (11 / 12) + JSON_BUTTON_CHROME;
    }
    return JSON_PREVIEW_CHARS * charWidth * (11 / 12) + JSON_BUTTON_CHROME;
  }
  const { kind, text } = codec.display(value, column);
  if (kind === "bool") {
    return text.length * charWidth * (10 / 12) + BADGE_CHROME;
  }
  if (kind !== "text") return cellTextUnits(text) * charWidth;
  return (
    cellTextUnits(text) * charWidth +
    (column.foreignKey ? FK_BUTTON_WIDTH : 0)
  );
}

const DEFAULT_TYPE_CHAR_WIDTH = gridMetrics(CODE_SIZE.default).typeCharWidth;

// The interface font is about 1/14 wider than `typeCharWidth`. The name's slack covers that at the
// default size, but not once it has grown with the text.
function typeLabelCharWidth(typeCharWidth: number): number {
  return typeCharWidth + Math.max(0, typeCharWidth - DEFAULT_TYPE_CHAR_WIDTH) / 14;
}

export function headerWidth(column: ColumnDefinition, charWidth: number, typeCharWidth: number): number {
  let width = CELL_PADDING_X + HEADER_SORT_WIDTH + SAFETY;
  if (column.isPrimary) width += HEADER_ICON_WIDTH;
  if (column.foreignKey) width += HEADER_ICON_WIDTH;
  width += cellTextUnits(column.name) * charWidth;
  if (column.type !== "unknown") {
    width += 6 + `(${shortColumnType(column.type)})`.length * typeLabelCharWidth(typeCharWidth);
  }
  return Math.ceil(width);
}

/** Width a cell needs while its text is being edited. */
export function editingCellWidth(text: string, charWidth: number): number {
  return Math.ceil(cellTextUnits(text || " ") * charWidth + CELL_PADDING_X + SAFETY);
}

/**
 * Fixed column widths for a table that is virtualised: each column fits its
 * header and its widest loaded cell, which is what auto layout would produce
 * if every row were in the DOM.
 */
export function estimateColumnWidths(
  columns: readonly ColumnDefinition[],
  rows: readonly Record<string, unknown>[],
  options: ColumnWidthOptions,
): number[] {
  const { charWidth, typeCharWidth, pending, codec = sqlCellCodec } = options;
  return columns.map((column) => {
    let widest = 0;
    for (let i = 0; i < rows.length; i++) {
      const width = valueWidth(rows[i][column.name], column, charWidth, codec);
      if (width > widest) widest = width;
    }
    for (const update of pending) {
      if (update.columnName !== column.name) continue;
      widest = Math.max(widest, valueWidth(update.newValue, column, charWidth, codec));
    }
    const cells = Math.ceil(widest + CELL_PADDING_X + SAFETY);
    return Math.max(cells, headerWidth(column, charWidth, typeCharWidth));
  });
}
