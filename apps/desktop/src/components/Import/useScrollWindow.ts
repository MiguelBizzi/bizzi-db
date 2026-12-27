import { useState, type UIEvent } from 'react';
import { rootScale } from '../../lib/appearance/rootScale';
import { rowsInView, WINDOWED_FROM } from '../../lib/selectList';

const REM_PX = 16;

/** The items to mount of a scrolled list whose items all have one size. Sizes are in rem. */
export function useScrollWindow(axis: 'x' | 'y', itemSize: number, viewport: number, count: number) {
  const [first, setFirst] = useState(0);
  const { start, end } =
    count > WINDOWED_FROM
      ? rowsInView({ scrollTop: first * itemSize, viewportHeight: viewport + itemSize, rowHeight: itemSize, rowCount: count })
      : { start: 0, end: count };
  return {
    start,
    end,
    onScroll: ({ currentTarget }: UIEvent<HTMLElement>) => {
      const offset = axis === 'x' ? currentTarget.scrollLeft : currentTarget.scrollTop;
      setFirst(Math.floor(offset / (itemSize * REM_PX * rootScale())));
    },
  };
}
