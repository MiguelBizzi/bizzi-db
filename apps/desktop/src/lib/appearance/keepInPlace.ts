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
