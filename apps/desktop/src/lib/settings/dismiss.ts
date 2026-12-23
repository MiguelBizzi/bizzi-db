import { isTextInputTarget } from '../commands/context';

/** Whether this keydown leaves Settings. Menus prevent the default of an Escape they used. */
export function isSettingsDismissKey(
  event: Pick<KeyboardEvent, 'key' | 'defaultPrevented' | 'target'>,
): boolean {
  if (event.key !== 'Escape' || event.defaultPrevented) return false;
  return !isTextInputTarget(event.target as Element | null);
}

/**
 * Remembers where the focus is, and returns what puts it back. A cell editor is gone by then, as
 * losing the focus closes it, so the nearest focusable parent stands in for it.
 */
export function focusReturner(active: HTMLElement | null): () => void {
  const holder = active?.parentElement?.closest<HTMLElement>('[tabindex]') ?? null;
  return () => [active, holder].find((element) => element?.isConnected)?.focus({ preventScroll: true });
}
