/**
 * Makes a change that scales the page and scrolls back by what it moved `element`, so a button
 * stays under the pointer. WebKit has no scroll anchoring to do it.
 */
export function keepInPlace(
  element: { getBoundingClientRect(): { top: number } },
  scroller: { scrollTop: number } | null,
  change: () => void
): void {
  const before = element.getBoundingClientRect().top;
  change();
  if (scroller) scroller.scrollTop += element.getBoundingClientRect().top - before;
}

/** The element at the top edge of a scrolled `scroller`. */
export function firstVisible(scroller: Element): Element {
  const { top } = scroller.getBoundingClientRect();
  let at = scroller;
  for (;;) {
    const next = [...at.children].find((child) => child.getBoundingClientRect().bottom > top);
    if (!next) return at;
    if (next.getBoundingClientRect().top >= top) return next;
    at = next;
  }
}

/** `keepInPlace` for a change made from the keyboard or a menu: what is being read stays put. */
export function keepViewInPlace(scroller: HTMLElement | null, change: () => void): void {
  // At the very top the page stays there.
  if (!scroller || scroller.scrollTop === 0) return change();
  keepInPlace(firstVisible(scroller), scroller, change);
}
