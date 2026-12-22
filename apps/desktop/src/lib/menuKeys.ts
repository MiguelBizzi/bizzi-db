/** The number of the item to focus, or what to do with the menus. */
type MenuKey = number | 'choose' | 'submenu' | 'back' | 'close';

/** What a key does in a menu, where `index` is the focused one of its `count` enabled items, or -1. */
export function menuKey(
  key: string,
  { index, count, hasSubmenu, inSubmenu }: { index: number; count: number; hasSubmenu: boolean; inSubmenu: boolean },
): MenuKey | undefined {
  if (key === 'Tab') return 'close';
  if (key === 'Escape') return inSubmenu ? 'back' : 'close';
  if (key === 'ArrowLeft') return inSubmenu ? 'back' : undefined;
  if (count === 0) return undefined;
  switch (key) {
    case 'ArrowDown':
      return (index + 1) % count;
    case 'ArrowUp':
      return index <= 0 ? count - 1 : index - 1;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    case 'ArrowRight':
      return hasSubmenu ? 'submenu' : undefined;
    case 'Enter':
    case ' ':
      return hasSubmenu ? 'submenu' : 'choose';
    default:
      return undefined;
  }
}

/**
 * The end of a menu that a key moves the focus to when the menu was opened with the mouse, which leaves
 * the focus outside. Without it these keys would scroll the page, and a scroll closes the menu.
 */
export function menuEntry({
  key,
  altKey,
  ctrlKey,
  metaKey,
}: Pick<KeyboardEvent, 'key' | 'altKey' | 'ctrlKey' | 'metaKey'>): 'first' | 'last' | undefined {
  if (altKey || ctrlKey || metaKey) return undefined;
  if (key === 'ArrowDown' || key === 'Home') return 'first';
  if (key === 'ArrowUp' || key === 'End') return 'last';
  return undefined;
}

/**
 * Whether a key pressed without Ctrl, Alt or Cmd is kept from what is under the menu. The window needs
 * the function and browser keys: it stops the ones that would reload the webview.
 */
export function staysInMenu(key: string): boolean {
  return !/^(F\d+|Browser\w+)$/.test(key);
}

/** Choosing an item moves the focus while Enter is still down, and its repeats would press what has it now. */
export function heldChoice() {
  let held = false;
  return {
    chosen() {
      held = true;
    },
    ignores({ key, repeat }: { key: string; repeat: boolean }): boolean {
      if (!repeat) held = false;
      return held && key === 'Enter';
    },
  };
}
