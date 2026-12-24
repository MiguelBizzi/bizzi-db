function focusableParent(element: HTMLElement | null): HTMLElement | null {
  return element?.parentElement?.closest<HTMLElement>('[tabindex]') ?? null;
}

/**
 * Returns what puts the focus back on `active`. A cell editor is gone by then, as losing the focus
 * closes it, so the nearest focusable parent stands in for it.
 */
export function focusReturner(active: HTMLElement | null): () => void {
  const holder = focusableParent(active);
  return () => [active, holder].find((element) => element?.isConnected)?.focus({ preventScroll: true });
}

/** What gets the focus when a menu closes. In a table cell the button is removed with the menu. */
export function menuFocusTarget(button: HTMLElement | null, inCell: boolean): HTMLElement | null {
  return inCell ? focusableParent(button) : button;
}
