import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { clippingPane, menuShift } from '../../lib/menuShift';
import { Popover } from './Popover';

interface AnchoredMenuProps {
  /** Edge of the trigger the menu lines up with, unless the pane would clip it. */
  align: 'left' | 'right';
  className: string;
  children: ReactNode;
}

/** Menu under a trigger. Its parent element must be positioned and wrap the trigger. */
export function AnchoredMenu({ align, className, children }: AnchoredMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [shift, setShift] = useState(0);

  // Before effects run: focusing an input in a clipped menu would scroll the whole pane.
  useLayoutEffect(() => {
    const menu = menuRef.current;
    const anchor = menu?.parentElement?.getBoundingClientRect();
    if (!menu || !anchor) return;
    const width = menu.offsetWidth;
    const left = align === 'left' ? anchor.left : anchor.right - width;
    setShift(menuShift({ left, width }, clippingPane(menu)));
  }, [align]);

  return (
    <Popover
      ref={menuRef}
      origin="top"
      style={align === 'left' ? { left: shift } : { right: -shift }}
      className={`absolute ${className}`}
    >
      {children}
    </Popover>
  );
}
