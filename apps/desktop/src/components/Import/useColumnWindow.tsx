import type { CSSProperties } from 'react';
import { WINDOWED_FROM } from '../../lib/selectList';
import { useScrollWindow } from './useScrollWindow';

const COLUMN_REM = 10;
/** The widest the import dialog gets, and wider than the Pending Changes drawer. */
const VIEW_REM = 56;

export const COLUMN_WIDTH: CSSProperties = {
  width: `${COLUMN_REM}rem`,
  minWidth: `${COLUMN_REM}rem`,
  maxWidth: `${COLUMN_REM}rem`,
};

/** The columns to mount of a wide table, and the cells that stand in for the rest of each row. */
export function useColumnWindow(count: number) {
  const { start, end, onScroll } = useScrollWindow('x', COLUMN_REM, VIEW_REM, count);
  const spacer = (columns: number) =>
    columns > 0 && <td aria-hidden style={{ minWidth: `${columns * COLUMN_REM}rem` }} />;
  return { start, end, onScroll, windowed: count > WINDOWED_FROM, before: spacer(start), after: spacer(count - end) };
}
