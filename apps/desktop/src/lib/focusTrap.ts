const FOCUSABLE = 'button:enabled, input:enabled, select:enabled, textarea:enabled, [href], [tabindex="0"]';

/** Where Tab goes instead of leaving `items`; `null` lets the browser move the focus. */
export function wrappedFocus<E>(items: readonly E[], active: E | null, backwards: boolean): E | null {
  if (items.length === 0) return null;
  const first = items[0]!;
  const last = items.at(-1)!;
  if (active === null || !items.includes(active)) return backwards ? last : first;
  if (backwards) return active === first ? last : null;
  return active === last ? first : null;
}

/**
 * Keeps Tab inside `panel`, and brings it back when the focus is elsewhere: a control disabled while
 * focused leaves it on the page, and Tab in a menu mounted outside the panel moves it behind the dialog.
 */
export function keepTabInside(event: KeyboardEvent, panel: HTMLElement | null): void {
  if (event.key !== 'Tab' || event.defaultPrevented || !panel) return;
  const items = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)];
  const target = wrappedFocus(items, document.activeElement as HTMLElement | null, event.shiftKey);
  if (!target) return;
  event.preventDefault();
  target.focus();
}
