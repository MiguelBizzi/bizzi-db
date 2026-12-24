import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { AnimatePresence, useIsPresent } from 'motion/react';
import { Popover } from './Popover';
import { useEffect, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { ChevronRight } from 'lucide-react';
import { heldChoice, menuEntry, menuKey, staysInMenu } from '../../lib/menuKeys';
import { rootScale } from '../../lib/appearance/rootScale';
import { useWorkspaceCovered } from '../../lib/settings/workspaceCovered';

export interface ContextMenuItem {
  id: string;
  label: string;
  hint?: string;
  icon?: ReactNode;
  disabled?: boolean;
  danger?: boolean;
  separator?: boolean;
  submenu?: ContextMenuItem[];
  onSelect?: () => void;
}

interface ContextMenuProps {
  x: number;
  y: number;
  items: ContextMenuItem[];
  onClose: () => void;
}

const PANEL =
  'min-w-44 bg-popover border border-border rounded-xl shadow-2xl p-1.5 text-xs text-popover-foreground';

/** The `min-w-44` submenu and its padding, at the default interface size. */
const SUBMENU_WIDTH = 196;

const ITEM =
  'w-full flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-lg text-left font-sans hover:bg-accent focus-visible:outline-none focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/60 disabled:opacity-40 disabled:pointer-events-none disabled:hover:bg-transparent';

const ITEM_DEFAULT = 'text-foreground';
const ITEM_DANGER = 'text-rose-400 hover:bg-rose-500/10';

const held = heldChoice();
let lastInput: 'key' | 'pointer' = 'pointer';
if (typeof window !== 'undefined') {
  // Capturing, as components stop these events. WebKit does not focus a button that is clicked, so
  // the focused element does not tell how a menu was opened.
  window.addEventListener(
    'keydown',
    (event) => {
      lastInput = 'key';
      if (!held.ignores(event)) return;
      event.preventDefault();
      event.stopPropagation();
    },
    true,
  );
  window.addEventListener('pointerdown', () => (lastInput = 'pointer'), true);
}

function enabledItems(menu: Element): HTMLElement[] {
  return [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]:enabled')].filter(
    (item) => item.closest('[role="menu"]') === menu,
  );
}

/** The items' keyboard focus must not scroll the page: a scroll closes the menu. */
const focus = (element: HTMLElement | null | undefined) => element?.focus({ preventScroll: true });

/**
 * It takes the focus when it is opened from the keyboard, or at the first arrow key after the mouse
 * opened it, and gives it back when it closes. Its button needs
 * `data-menu-trigger` and `aria-expanded`, so that a click on it closes the menu instead of
 * opening it again.
 */
export function ContextMenu({ x, y, items, onClose }: ContextMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const returnTo = useRef<HTMLElement>(null);
  const isPresent = useIsPresent();

  useEffect(() => {
    const panel = ref.current;
    if (!isPresent || !panel || lastInput !== 'key' || panel.contains(document.activeElement)) return;
    returnTo.current = document.activeElement as HTMLElement | null;
    focus(enabledItems(panel)[0] ?? panel);
    // Opened again while it eases out, the menu is the same one.
  }, [isPresent]);

  useEffect(() => {
    if (!isPresent) return;
    const onEntry = (event: KeyboardEvent) => {
      const panel = ref.current;
      const end = menuEntry(event);
      if (!end || !panel || panel.contains(document.activeElement)) return;
      event.preventDefault();
      event.stopPropagation();
      returnTo.current = document.activeElement as HTMLElement | null;
      focus(enabledItems(panel).at(end === 'first' ? 0 : -1) ?? panel);
    };
    // Capturing, so that a text field or the grid that has the focus does not get the key.
    window.addEventListener('keydown', onEntry, true);
    return () => window.removeEventListener('keydown', onEntry, true);
  }, [isPresent]);

  const releaseFocus = () => {
    if (ref.current?.contains(document.activeElement)) focus(returnTo.current);
  };

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Layout size, not the rect: the panel is scaled down while it animates in.
    setPos({
      left: Math.max(8, Math.min(x, window.innerWidth - el.offsetWidth - 8)),
      top: Math.max(8, Math.min(y, window.innerHeight - el.offsetHeight - 8)),
    });
  }, [x, y, items]);

  useEffect(() => {
    const onPointer = (event: MouseEvent) => {
      const target = event.target as Element;
      if (ref.current?.contains(target)) return;
      if (target.closest?.('[data-menu-trigger][aria-expanded="true"]')) return;
      onClose();
    };
    // A click without a mousedown: another menu's button, pressed with the keyboard.
    const onKeyboardClick = (event: MouseEvent) => {
      if (event.detail === 0) onPointer(event);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    const onScroll = () => {
      releaseFocus();
      onClose();
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('click', onKeyboardClick, true);
    document.addEventListener('keydown', onKey);
    document.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('click', onKeyboardClick, true);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('scroll', onScroll, true);
    };
  }, [onClose]);

  const covered = useWorkspaceCovered();
  useEffect(() => {
    if (covered) onClose();
  }, [covered, onClose]);

  const onKeyDown = (event: ReactKeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    // React passes the event on to the component that drew the menu, such as the grid.
    if (staysInMenu(event.key)) event.stopPropagation();
    const target = event.target as HTMLElement;
    const menu = target.closest('[role="menu"]');
    if (!menu) return;
    const items = enabledItems(menu);
    const index = items.indexOf(target);
    const action = menuKey(event.key, {
      index,
      count: items.length,
      hasSubmenu: items[index]?.getAttribute('aria-haspopup') === 'menu',
      inSubmenu: menu !== ref.current,
    });
    if (action === undefined) return;
    if (action === 'choose') {
      // The button is pressed by the browser. A key held since the menu opened is not a choice.
      if (event.repeat) event.preventDefault();
      return;
    }
    event.preventDefault();
    if (action === 'close') {
      releaseFocus();
      onClose();
    } else if (action === 'submenu') {
      if (target.getAttribute('aria-expanded') !== 'true') flushSync(() => target.click());
      const submenu = target.parentElement?.querySelector('[role="menu"]');
      focus(submenu && enabledItems(submenu)[0]);
    } else if (action === 'back') {
      const parent = menu.parentElement?.querySelector<HTMLElement>(':scope > [role="menuitem"]');
      focus(parent);
      parent?.click();
    } else {
      focus(items[action]);
    }
  };

  const choose = (item: ContextMenuItem) => {
    held.chosen();
    // First, as the item may move the focus itself.
    releaseFocus();
    item.onSelect?.();
    onClose();
  };

  return createPortal(
    <Popover
      ref={ref}
      role="menu"
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className={`fixed z-[220] outline-none ${PANEL}`}
      style={{ left: pos.left, top: pos.top, transformOrigin: 'top left' }}
    >
      {items.map((item) => (
        <MenuRow key={item.id} item={item} onChoose={choose} />
      ))}
    </Popover>,
    document.body
  );
}

function MenuRow({ item, onChoose }: { item: ContextMenuItem; onChoose: (item: ContextMenuItem) => void }) {
  const [open, setOpen] = useState(false);
  const [flip, setFlip] = useState(false);
  const rowRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || !rowRef.current) return;
    const rect = rowRef.current.getBoundingClientRect();
    setFlip(rect.right + SUBMENU_WIDTH * rootScale() > window.innerWidth);
  }, [open]);

  if (item.separator) {
    return <div role="separator" className="h-px bg-border my-1 mx-1" />;
  }

  const itemClass = `${ITEM} ${item.danger ? ITEM_DANGER : ITEM_DEFAULT}`;

  const body = (
    <>
      <span className="flex items-center gap-2 min-w-0">
        {item.icon}
        <span className="truncate">{item.label}</span>
      </span>
      <span className="flex items-center gap-2 shrink-0 min-w-0">
        {item.hint ? (
          <span className="text-[0.625rem] text-muted-foreground font-mono truncate max-w-28">
            {item.hint}
          </span>
        ) : null}
        {item.submenu ? (
          <ChevronRight className="w-3 h-3 text-muted-foreground shrink-0" />
        ) : null}
      </span>
    </>
  );

  if (item.submenu) {
    return (
      <div
        ref={rowRef}
        className="relative"
        onMouseEnter={() => {
          if (!item.disabled) setOpen(true);
        }}
        onMouseLeave={() => {
          // The keyboard is in the submenu, and would lose its place.
          if (rowRef.current?.querySelector('[role="menu"]')?.contains(document.activeElement)) return;
          setOpen(false);
        }}
      >
        <button
          type="button"
          role="menuitem"
          aria-haspopup="menu"
          aria-expanded={open}
          disabled={item.disabled}
          className={itemClass}
          onClick={() => {
            if (!item.disabled) setOpen((current) => !current);
          }}
        >
          {body}
        </button>
        <AnimatePresence>
        {open && !item.disabled && (
          <Popover
            origin={flip ? 'right' : 'left'}
            role="menu"
            className={`absolute top-0 z-10 ${PANEL} ${
              flip ? 'right-full mr-1' : 'left-full ml-1'
            }`}
          >
            {item.submenu.map((child) => (
              <MenuRow key={child.id} item={child} onChoose={onChoose} />
            ))}
          </Popover>
        )}
        </AnimatePresence>
      </div>
    );
  }

  return (
    <button
      type="button"
      role="menuitem"
      disabled={item.disabled}
      className={itemClass}
      onClick={() => {
        if (!item.disabled) onChoose(item);
      }}
    >
      {body}
    </button>
  );
}
