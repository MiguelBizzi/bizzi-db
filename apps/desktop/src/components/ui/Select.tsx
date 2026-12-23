import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { AnimatePresence } from 'motion/react';
import { Popover } from './Popover';
import { createPortal, flushSync } from 'react-dom';
import { Check, ChevronDown, Search } from 'lucide-react';
import { useI18n } from '../../i18n';
import { rootScale } from '../../lib/appearance/rootScale';
import {
  groupedRows,
  highlightTarget,
  matchingOptions,
  rowsInView,
  scrollTopToReveal,
  WINDOWED_FROM,
} from '../../lib/selectList';
import { useWorkspaceCovered } from '../../lib/settings/workspaceCovered';

// Pixels at the default interface size, matching the classes on the menu below.
const LIST_MAX_HEIGHT = 224;
const LIST_PADDING = 8;
const SEARCH_HEIGHT = 44;
const MENU_GAP = 12;
const ROW_HEIGHT = { sm: 28, md: 32 };

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  emoji?: string;
  dotClassName?: string;
  /** A CSS font stack the label is drawn in. */
  fontFamily?: string;
  /** Heading shown above the first of the neighbouring options that share it. */
  group?: string;
  /** What the search looks at instead of the label and the value. */
  searchText?: string;
}

interface SelectProps<T extends string> {
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  id?: string;
  'aria-label'?: string;
  size?: 'sm' | 'md';
  placement?: 'top' | 'bottom';
  className?: string;
  searchable?: boolean;
  placeholder?: string;
  disabled?: boolean;
  /** `cell` fills a table cell like its inline text editor, and the menu grows to fit its options. */
  variant?: 'field' | 'cell';
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function Select<T extends string>({
  value,
  options,
  onChange,
  id,
  'aria-label': ariaLabel,
  size = 'md',
  placement = 'bottom',
  className,
  searchable = false,
  placeholder,
  disabled = false,
  variant = 'field',
  defaultOpen = false,
  onOpenChange,
}: SelectProps<T>) {
  const { t } = useI18n();
  const [open, setOpenState] = useState(defaultOpen);
  const setOpen = (next: boolean | ((current: boolean) => boolean)) => {
    const resolved = typeof next === 'function' ? next(open) : next;
    setOpenState(resolved);
    onOpenChange?.(resolved);
  };
  const [query, setQuery] = useState('');
  const [menuBox, setMenuBox] = useState<{
    top: number;
    bottom: number;
    left: number;
    width: number;
  } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [highlighted, setHighlighted] = useState(-1);
  // The menu mounts a render after `open` flips (it waits for `menuBox`), so focusing from the
  // open effect would find no input yet.
  const focusOnMount = useCallback((node: HTMLInputElement | null) => node?.focus(), []);
  const listId = useId();
  const optionId = (index: number) => `${listId}-${index}`;
  const selected = options.find((option) => option.value === value);
  const compact = size === 'sm';
  const inCell = variant === 'cell';
  const filtered = useMemo(
    () => (searchable ? matchingOptions(options, query) : options),
    [options, query, searchable]
  );
  const rows = useMemo(() => groupedRows(filtered), [filtered]);
  // A cell's menu is as wide as its widest option, so all of them have to be there.
  const windowed = !inCell && rows.length > WINDOWED_FROM;
  const scale = open ? rootScale() : 1;
  const rowHeight = ROW_HEIGHT[size] * scale;
  const { start, end } = windowed
    ? rowsInView({ scrollTop, viewportHeight: LIST_MAX_HEIGHT * scale, rowHeight, rowCount: rows.length })
    : { start: 0, end: rows.length };

  const scrollList = (top: number) => {
    if (listRef.current) listRef.current.scrollTop = top;
    setScrollTop(top);
  };
  const reveal = (index: number) => {
    const row = rows.findIndex((candidate) => 'index' in candidate && candidate.index === index);
    if (row === -1 || !listRef.current) return;
    const viewportHeight = (LIST_MAX_HEIGHT - LIST_PADDING) * scale;
    scrollList(scrollTopToReveal(row, { scrollTop: listRef.current.scrollTop, viewportHeight, rowHeight }));
  };

  const close = () => {
    // First, so that a parent that moves the focus itself has the last word.
    buttonRef.current?.focus({ preventScroll: true });
    setOpen(false);
  };
  const choose = (option: SelectOption<T>) => {
    if (menuRef.current?.contains(document.activeElement)) buttonRef.current?.focus({ preventScroll: true });
    onChange(option.value);
    setOpen(false);
  };
  const onSearchKeyDown = (event: ReactKeyboardEvent) => {
    event.stopPropagation();
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const option = filtered[highlighted];
      if (option?.value === value) close();
      else if (option) choose(option);
      return;
    }
    const target = highlightTarget(event.key, highlighted, filtered.length);
    if (target === null) return;
    event.preventDefault();
    setHighlighted(target);
    reveal(target);
  };

  useEffect(() => {
    if (!open) {
      setQuery('');
      setMenuBox(null);
      setScrollTop(0);
      setHighlighted(-1);
      return;
    }
    const updateBox = () => {
      const rect = rootRef.current?.getBoundingClientRect();
      if (!rect) return;
      setMenuBox({
        top: rect.top,
        bottom: rect.bottom,
        left: rect.left,
        width: rect.width,
      });
    };
    updateBox();
    const onScroll = (event: Event) => {
      if (!menuRef.current?.contains(event.target as Node)) updateBox();
    };
    const onPointer = (event: MouseEvent) => {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', updateBox);
    document.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', updateBox);
      document.removeEventListener('scroll', onScroll, true);
    };
  }, [open]);

  const covered = useWorkspaceCovered();
  useEffect(() => {
    if (covered && open) setOpen(false);
  }, [covered, open]);

  const menuReady = open && menuBox !== null;
  useLayoutEffect(() => {
    if (!menuReady) return;
    const index = options.findIndex((option) => option.value === value);
    setHighlighted(index);
    reveal(index);
    // Only as the menu appears; afterwards the user decides what is on screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menuReady]);

  // From all options, not the matching ones, or the menu could change sides during a search.
  const menuHeight =
    (Math.min(LIST_MAX_HEIGHT, groupedRows(options).length * ROW_HEIGHT[size] + LIST_PADDING) +
      (searchable ? SEARCH_HEIGHT : 0) +
      MENU_GAP) *
    scale;
  const openUp =
    placement === 'top' ||
    (menuBox !== null &&
      window.innerHeight - menuBox.bottom < menuHeight &&
      menuBox.top > window.innerHeight - menuBox.bottom);

  return (
    <div ref={rootRef} className={`${inCell ? '' : 'relative'} ${className ?? ''}`}>
      <button
        ref={buttonRef}
        id={id}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          setOpen((current) => !current);
        }}
        className={`w-full flex items-center ${inCell ? 'gap-[8px]' : 'gap-2'} bg-background text-foreground focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed ${
          inCell
            ? 'h-full px-[12px] text-data border-2 border-primary rounded-none'
            : `border border-border hover:border-primary/50 focus:border-primary transition-colors ${
                compact ? 'h-7 px-2 rounded-lg text-xs' : 'h-9 px-3 rounded-xl text-xs'
              }`
        }`}
      >
        <OptionMark option={selected} showEmoji={false} />
        <span
          className={`flex-1 text-left truncate ${
            selected ? '' : 'text-muted-foreground'
          }`}
          style={{ fontFamily: selected?.fontFamily }}
        >
          {selected?.label ?? placeholder ?? ''}
        </span>
        <ChevronDown
          className={`text-muted-foreground shrink-0 transition-transform ${
            inCell ? 'w-[14px] h-[14px]' : compact ? 'w-3 h-3' : 'w-3.5 h-3.5'
          } ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {createPortal(
        <AnimatePresence>
        {open && menuBox && (
        <Popover
          origin={openUp ? 'bottom' : 'top'}
          ref={menuRef}
          className="fixed z-[200] bg-popover border border-border rounded-xl shadow-lg overflow-hidden"
          style={{
            left: menuBox.left,
            ...(inCell
              ? {
                  minWidth: menuBox.width,
                  width: 'max-content',
                  maxWidth: Math.max(menuBox.width, window.innerWidth - menuBox.left - 8),
                }
              : { width: menuBox.width }),
            ...(openUp
              ? { bottom: window.innerHeight - menuBox.top + 4 }
              : { top: menuBox.bottom + 4 }),
          }}
        >
          {searchable && (
            <div className="relative px-2 pt-2 pb-1">
              <Search className="w-3.5 h-3.5 absolute left-4 top-4 text-muted-foreground" />
              <input
                ref={focusOnMount}
                type="search"
                role="combobox"
                aria-label={t('ui.select.searchPlaceholder')}
                aria-autocomplete="list"
                aria-expanded
                aria-controls={listId}
                aria-activedescendant={highlighted in filtered ? optionId(highlighted) : undefined}
                value={query}
                placeholder={t('ui.select.searchPlaceholder')}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setHighlighted(event.target.value.trim() ? 0 : -1);
                  scrollList(0);
                }}
                onKeyDown={onSearchKeyDown}
                className="w-full h-8 pl-7 pr-2 bg-background border border-border rounded-lg text-xs text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary"
              />
            </div>
          )}
          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            className="py-1 max-h-56 overflow-y-auto"
            onScroll={
              windowed
                ? (event) => {
                    const top = Math.floor(event.currentTarget.scrollTop / rowHeight) * rowHeight;
                    // Before the next paint, or a fast scroll shows an empty gap.
                    flushSync(() => setScrollTop(top));
                  }
                : undefined
            }
          >
            {filtered.length === 0 && (
              <li className="px-3 py-2 text-xs text-muted-foreground">{t('ui.select.noMatches')}</li>
            )}
            {start > 0 && <li role="presentation" style={{ height: start * rowHeight }} />}
            {rows.slice(start, end).map((row) => {
              if ('heading' in row) {
                return (
                  <li
                    key={`heading ${row.heading}`}
                    role="presentation"
                    className={`px-3 truncate text-[0.6875rem] leading-4 text-muted-foreground font-label ${
                      compact ? 'py-1.5' : 'py-2'
                    }`}
                  >
                    {row.heading}
                  </li>
                );
              }
              const option = filtered[row.index]!;
              const active = option.value === value;
              const isHighlighted = searchable && row.index === highlighted;
              return (
                <li key={option.value} role="presentation">
                  <button
                    id={optionId(row.index)}
                    type="button"
                    role="option"
                    aria-selected={active}
                    aria-setsize={windowed ? filtered.length : undefined}
                    aria-posinset={windowed ? row.index + 1 : undefined}
                    title={option.fontFamily && option.label}
                    onClick={() => choose(option)}
                    className={`w-full px-3 min-w-0 flex items-center gap-2 text-left text-xs transition-colors ${
                      compact ? 'py-1.5' : 'py-2'
                    } ${
                      active
                        ? `${isHighlighted ? 'bg-primary/25' : 'bg-primary/15'} text-primary`
                        : `${isHighlighted ? 'bg-accent' : 'hover:bg-accent'} text-foreground`
                    }`}
                  >
                    <OptionMark option={option} />
                    <span className="flex-1 min-w-0 truncate pr-2" style={{ fontFamily: option.fontFamily }}>
                      {option.label}
                    </span>
                    {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                  </button>
                </li>
              );
            })}
            {end < rows.length && <li role="presentation" style={{ height: (rows.length - end) * rowHeight }} />}
          </ul>
        </Popover>
        )}
        </AnimatePresence>,
        document.body
      )}
    </div>
  );
}

function OptionMark<T extends string>({
  option,
  showEmoji = true,
}: {
  option?: SelectOption<T>;
  showEmoji?: boolean;
}) {
  if (!option) return null;
  return (
    <span className="inline-flex items-center gap-1.5 shrink-0">
      {option.dotClassName && (
        <span className={`w-2.5 h-2.5 rounded-full shadow-sm ${option.dotClassName}`} />
      )}
      {showEmoji && option.emoji && <span className="text-sm leading-none">{option.emoji}</span>}
    </span>
  );
}
