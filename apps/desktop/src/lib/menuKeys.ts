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
