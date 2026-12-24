import {
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type Ref,
} from 'react';
import { AnimatePresence } from 'motion/react';
import { useI18n } from '../../i18n';
import { Popover } from '../ui/Popover';
import { createPortal } from 'react-dom';
import type { ColumnDefinition, DatabaseDialect } from '../../types';
import {
  applyFilterCompletion,
  filterExpressionCompletions,
  type FilterCompletion,
} from '../../lib/filterExpression';

export interface FilterExpressionInputHandle {
  focus(): void;
}

interface FilterExpressionInputProps {
  ref?: Ref<FilterExpressionInputHandle>;
  value: string;
  onChange: (value: string) => void;
  onSubmit: (value: string) => boolean;
  columns: ColumnDefinition[];
  dialect: DatabaseDialect;
  valueHints: Record<string, string[]>;
  error: string | null;
  placeholder?: string;
  autoFocus?: boolean;
}

export function FilterExpressionInput({
  ref,
  value,
  onChange,
  onSubmit,
  columns,
  dialect,
  valueHints,
  error,
  placeholder,
  autoFocus = false,
}: FilterExpressionInputProps) {
  const { t } = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => ({ focus: () => inputRef.current?.focus() }), []);
  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const menuRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const [cursor, setCursor] = useState(0);
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(0);
  const [menuBox, setMenuBox] = useState<{
    top: number;
    left: number;
    width: number;
  } | null>(null);

  const completions = useMemo(
    () => filterExpressionCompletions(value, cursor, columns, dialect, valueHints),
    [value, cursor, columns, dialect, valueHints]
  );
  const showMenu = open && completions.length > 0;

  useEffect(() => {
    setHighlighted(0);
  }, [value, cursor, showMenu]);

  useEffect(() => {
    if (!showMenu) {
      setMenuBox(null);
      return;
    }
    const updateBox = () => {
      const rect = inputRef.current?.getBoundingClientRect();
      if (!rect) return;
      setMenuBox({ top: rect.bottom, left: rect.left, width: rect.width });
    };
    updateBox();
    window.addEventListener('resize', updateBox);
    document.addEventListener('scroll', updateBox, true);
    return () => {
      window.removeEventListener('resize', updateBox);
      document.removeEventListener('scroll', updateBox, true);
    };
  }, [showMenu, value]);

  useEffect(() => {
    if (!showMenu) return;
    const onPointer = (event: MouseEvent) => {
      const target = event.target as Node;
      if (inputRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    return () => document.removeEventListener('mousedown', onPointer);
  }, [showMenu]);

  const applyItem = (item: FilterCompletion) => {
    const next = applyFilterCompletion(value, cursor, item);
    onChange(next.text);
    setCursor(next.cursor);
    requestAnimationFrame(() => {
      inputRef.current?.setSelectionRange(next.cursor, next.cursor);
      inputRef.current?.focus();
    });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      if (showMenu) {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
      }
      return;
    }
    if (event.key === 'Enter') {
      const caret = event.currentTarget.selectionStart ?? value.length;
      if (caret === value.length && onSubmit(value)) {
        event.preventDefault();
        setOpen(false);
        event.currentTarget.blur();
        return;
      }
      if (!showMenu) return;
      const item = completions[highlighted];
      if (!item) return;
      event.preventDefault();
      applyItem(item);
      return;
    }
    if (!showMenu) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setHighlighted((current) => (current + 1) % completions.length);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setHighlighted((current) => (current - 1 + completions.length) % completions.length);
    }
  };

  return (
    <div className="space-y-1">
      <input
        ref={inputRef}
        type="text"
        value={value}
        spellCheck={false}
        placeholder={placeholder ?? t('table.filterInput.placeholder')}
        aria-label={t('table.filterInput.ariaLabel')}
        role="combobox"
        aria-autocomplete="list"
        aria-controls={listId}
        aria-expanded={showMenu}
        aria-invalid={Boolean(error)}
        className={`w-full bg-card border rounded-lg px-2.5 py-1.5 text-data font-mono placeholder:font-label text-foreground placeholder-muted-foreground focus:outline-none ${
          error ? 'border-destructive focus:border-destructive' : 'border-border focus:border-primary'
        }`}
        onFocus={() => {
          setOpen(true);
        }}
        onBlur={() => {
          window.setTimeout(() => {
            if (menuRef.current?.contains(document.activeElement)) return;
            setOpen(false);
          }, 0);
        }}
        onChange={(event) => {
          setOpen(true);
          setCursor(event.target.selectionStart ?? event.target.value.length);
          onChange(event.target.value);
        }}
        onClick={(event) => {
          setCursor(event.currentTarget.selectionStart ?? value.length);
          setOpen(true);
        }}
        onKeyUp={(event) => {
          setCursor(event.currentTarget.selectionStart ?? value.length);
        }}
        onKeyDown={onKeyDown}
      />
      {error && (
        <p className="text-[0.6875rem] text-destructive font-label" role="alert">
          {error}
        </p>
      )}
      {createPortal(
          <AnimatePresence>
          {showMenu && menuBox && (
          <Popover
            ref={menuRef}
            className="fixed z-[200] bg-popover border border-border rounded-xl shadow-lg overflow-hidden"
            style={{
              left: menuBox.left,
              width: menuBox.width,
              top: menuBox.top + 4,
            }}
          >
            <ul id={listId} role="listbox" className="py-1 max-h-56 overflow-y-auto">
              {completions.map((item, index) => {
                const active = index === highlighted;
                return (
                  <li key={`${item.type}-${item.label}-${item.from}`} role="presentation">
                    <button
                      type="button"
                      role="option"
                      aria-selected={active}
                      className={`w-full px-3 py-1.5 min-w-0 flex items-center justify-between gap-2 text-left text-data font-mono transition-colors ${
                        active ? 'bg-primary/15 text-primary' : 'hover:bg-accent text-foreground'
                      }`}
                      onMouseEnter={() => setHighlighted(index)}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => applyItem(item)}
                    >
                      <span className="truncate">{item.label}</span>
                      <span className="text-[0.625rem] uppercase tracking-wide text-muted-foreground">
                        {t(`table.filterInput.types.${item.type}`)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Popover>
          )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
}
