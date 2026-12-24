const EDGE_GAP = 8;

/** How far to move a menu, in pixels, so the pane that clips it shows all of it. */
export function menuShift(
  menu: { left: number; width: number },
  pane: { left: number; right: number }
): number {
  const furthestLeft = pane.left + EDGE_GAP;
  const furthestRight = pane.right - EDGE_GAP - menu.width;
  return Math.max(furthestLeft, Math.min(menu.left, furthestRight)) - menu.left;
}

export function clippingPane(element: HTMLElement): { left: number; right: number } {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (getComputedStyle(parent).overflowX !== 'visible') return parent.getBoundingClientRect();
  }
  return { left: 0, right: window.innerWidth };
}
