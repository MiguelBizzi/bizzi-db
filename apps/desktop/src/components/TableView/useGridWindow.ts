import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";
import {
  GRID_COL_QUANTUM,
  GRID_OVERSCAN_PX,
  GRID_OVERSCAN_ROWS,
  GRID_ROW_QUANTUM,
  computeGridRange,
  sameGridRange,
  scrollTopForRowHeight,
  type GridRange,
} from "../../lib/gridWindow";

const INITIAL_RANGE: GridRange = {
  rowStart: 0,
  rowEnd: 40,
  colStart: 0,
  colEnd: 16,
};

interface UseGridWindowOptions {
  portRef: RefObject<HTMLElement | null>;
  rowCount: number;
  offsets: number[];
  leadingWidth: number;
  rowHeight: number;
  headerHeight: number;
}

/**
 * Tracks which rows and columns of a scroll port are near the viewport so
 * only those are mounted. Scrolling re-renders only when the window crosses a
 * row or column boundary, and does so synchronously so fast scrolls never
 * paint an empty gap.
 */
export function useGridWindow({
  portRef,
  rowCount,
  offsets,
  leadingWidth,
  rowHeight,
  headerHeight,
}: UseGridWindowOptions): GridRange {
  const [range, setRange] = useState<GridRange>(INITIAL_RANGE);
  const rangeRef = useRef(range);
  const geometry = useRef({ rowCount, offsets, leadingWidth, rowHeight, headerHeight });
  geometry.current = { rowCount, offsets, leadingWidth, rowHeight, headerHeight };

  // The last offset seen, and the row height it was measured in. Shrinking rows make the browser
  // clamp the port's own scrollTop before an effect can read it.
  const position = useRef({ scrollTop: 0, rowHeight });

  const update = useCallback(
    (sync: boolean) => {
      const port = portRef.current;
      if (!port) return;
      // A hidden port reports 0 and cannot be scrolled; the resize when it shows again runs this.
      if (port.clientHeight > 0) {
        const { scrollTop, rowHeight: measured } = position.current;
        const current = geometry.current.rowHeight;
        if (measured !== current) port.scrollTop = scrollTopForRowHeight(scrollTop, measured, current);
        position.current = { scrollTop: port.scrollTop, rowHeight: current };
      }
      const next = computeGridRange({
        scrollTop: port.scrollTop,
        scrollLeft: port.scrollLeft,
        viewportWidth: port.clientWidth,
        viewportHeight: port.clientHeight,
        overscanRows: GRID_OVERSCAN_ROWS,
        overscanPx: GRID_OVERSCAN_PX,
        rowQuantum: GRID_ROW_QUANTUM,
        colQuantum: GRID_COL_QUANTUM,
        ...geometry.current,
      });
      if (!sameGridRange(rangeRef.current, next)) {
        rangeRef.current = next;
        if (sync) flushSync(() => setRange(next));
        else setRange(next);
      }
    },
    [portRef],
  );

  // Geometry changed (new rows, new column widths): re-window before paint.
  useLayoutEffect(() => {
    update(false);
  }, [update, rowCount, offsets, leadingWidth, rowHeight, headerHeight]);

  useEffect(() => {
    const port = portRef.current;
    if (!port) return;
    const onScroll = () => update(true);
    port.addEventListener("scroll", onScroll, { passive: true });
    const observer = new ResizeObserver(() => update(false));
    observer.observe(port);
    return () => {
      port.removeEventListener("scroll", onScroll);
      observer.disconnect();
    };
  }, [portRef, update]);

  return range;
}

/** Tracks an element's content width so columns can stretch to fill it. */
export function useElementWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setWidth((prev) => (prev === el.clientWidth ? prev : el.clientWidth));
    read();
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

let measureContext: CanvasRenderingContext2D | null | undefined;

/**
 * Width of one character of a monospace font, given as a CSS `font` value. Measured again once the
 * font has loaded, since until then its fallback is what gets measured.
 */
export function useMonoCharWidth(font: string): number {
  const [width, setWidth] = useState(7.2);

  useLayoutEffect(() => {
    let current = true;
    const measure = () => {
      if (!current) return;
      if (measureContext === undefined) {
        measureContext = document.createElement("canvas").getContext("2d");
      }
      if (!measureContext) return;
      measureContext.font = font;
      const sample = 64;
      const next = measureContext.measureText("0".repeat(sample)).width / sample;
      if (next > 0) setWidth((prev) => (Math.abs(prev - next) < 0.005 ? prev : next));
    };
    measure();
    const fonts = document.fonts;
    // A font that fails to load leaves its fallback on screen, which is what was measured.
    void fonts?.load(font).then(measure, () => {});
    fonts?.addEventListener?.("loadingdone", measure);
    return () => {
      current = false;
      fonts?.removeEventListener?.("loadingdone", measure);
    };
  }, [font]);

  return width;
}
