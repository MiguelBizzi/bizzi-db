import { useLayoutEffect, useRef, type KeyboardEvent, type MouseEvent } from 'react';
import { ChevronRight, EllipsisVertical } from 'lucide-react';
import { useI18n } from '../../i18n';
import { previewText, type TreeRow } from '../../lib/document/docTree';
import type { NodeKind, TreeFormat } from '../../lib/jsonTree/format';
import { hasTextInput, isKeyError, type RowEdit } from '../../lib/jsonTree/rowEdit';
import type { MessageError } from '../../lib/messageError';
import { TypeBadge, toneVar } from '../DocumentView/TypeBadge';
import { Select } from '../ui/Select';

const INDENT_PX = 16;

interface RowBox {
  id: string;
  top: number;
  height: number;
}

const boxStyle = ({ top, height }: RowBox, depth: number) => ({ top, height, paddingLeft: 8 + depth * INDENT_PX });

const keyClass = (depth: number) =>
  `shrink-0 max-w-[40%] truncate ${depth === 0 ? 'font-semibold text-foreground' : 'text-[var(--syntax-function)]'}`;

export interface JsonTreeRowActions {
  activate: (row: TreeRow) => void;
  toggle: (row: TreeRow) => void;
  edit: (row: TreeRow) => void;
  openMenu: (row: TreeRow, x: number, y: number) => void;
  closeMenu: () => void;
}

interface JsonTreeRowProps extends RowBox {
  row: TreeRow;
  typeLabel: string;
  active: boolean;
  menuOpen: boolean;
  /** A click on the value opens the inline edit. */
  clickToEdit: boolean;
  actions: JsonTreeRowActions;
}

export function JsonTreeRow({ row, typeLabel, active, menuOpen, clickToEdit, actions, ...box }: JsonTreeRowProps) {
  const { t } = useI18n();
  const preview = previewText(row.value, undefined, t);
  const container = row.value.t === 'object' || row.value.t === 'array';
  return (
    <div
      id={box.id}
      role="treeitem"
      aria-level={row.depth + 1}
      aria-expanded={row.expandable ? row.expanded : undefined}
      aria-selected={active}
      onClick={() => actions.activate(row)}
      onDoubleClick={() => row.expandable && actions.toggle(row)}
      onContextMenu={(event) => {
        event.preventDefault();
        actions.openMenu(row, event.clientX, event.clientY);
      }}
      style={boxStyle(box, row.depth)}
      className={`group absolute inset-x-0 flex items-center gap-[6px] pr-[32px] font-mono text-data cursor-default select-none transition-colors hover:bg-accent/50 ${
        active ? 'outline-1 -outline-offset-1 outline-primary/70' : ''
      }`}
    >
      {row.expandable ? (
        <button
          type="button"
          tabIndex={-1}
          aria-label={t(row.expanded ? 'document.tree.collapse' : 'document.tree.expand')}
          onClick={(event) => {
            event.stopPropagation();
            actions.toggle(row);
          }}
          onDoubleClick={(event) => event.stopPropagation()}
          className="shrink-0 w-[16px] h-[16px] flex items-center justify-center rounded-[4px] text-muted-foreground hover:text-foreground hover:bg-accent"
        >
          <ChevronRight className={`w-[14px] h-[14px] ${row.expanded ? 'rotate-90' : ''}`} />
        </button>
      ) : (
        <span className="shrink-0 w-[16px]" />
      )}
      <span className={keyClass(row.depth)} title={row.key}>
        {row.key}
      </span>
      {row.depth > 0 && <span className="shrink-0 text-muted-foreground">:</span>}
      <TypeBadge label={typeLabel} size="data" />
      <span
        className={`min-w-0 truncate ${container ? 'text-muted-foreground' : ''} ${clickToEdit ? 'cursor-text' : ''}`}
        style={container ? undefined : { color: toneVar(typeLabel) }}
        title={container ? undefined : preview}
        onClick={
          clickToEdit
            ? (event) => {
                event.stopPropagation();
                actions.edit(row);
              }
            : undefined
        }
      >
        {preview}
      </span>
      <button
        type="button"
        // The tree is one tab stop; the next one is the menu of its active row.
        tabIndex={active ? 0 : -1}
        aria-label={t('ui.moreActions')}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        title={t('ui.moreActions')}
        data-menu-trigger
        onClick={(event) => {
          event.stopPropagation();
          if (menuOpen) {
            actions.closeMenu();
            return;
          }
          const rect = event.currentTarget.getBoundingClientRect();
          actions.openMenu(row, rect.left, rect.bottom + 4);
        }}
        onDoubleClick={(event) => event.stopPropagation()}
        className={`absolute right-[6px] top-1/2 -translate-y-1/2 p-[4px] rounded-[calc(var(--radius)/var(--ui-scale,1)_-_2px)] text-muted-foreground hover:text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 transition-opacity ${
          menuOpen ? 'opacity-100 bg-accent text-foreground' : 'opacity-60 group-hover:opacity-100'
        }`}
      >
        <EllipsisVertical className="w-[14px] h-[14px]" />
      </button>
    </div>
  );
}

const inputClass = (invalid: boolean) =>
  `box-border w-full h-full bg-background border-2 rounded-none px-[12px] py-0 font-mono text-data text-foreground outline-none ${
    invalid ? 'border-rose-500' : 'border-primary'
  }`;

const PLAIN_TEXT = { autoComplete: 'off', autoCorrect: 'off', autoCapitalize: 'off', spellCheck: false } as const;

interface JsonTreeEditRowProps extends RowBox {
  edit: RowEdit;
  depth: number;
  /** Shown when the node has no key to edit. */
  keyText: string;
  kinds: TreeFormat['kinds'];
  /** Type of a value that can only be edited in Text; its key can still change here. */
  textOnlyType: string | null;
  error: MessageError | null;
  onChange: (edit: RowEdit) => void;
  onCommit: () => void;
}

export function JsonTreeEditRow({
  edit,
  depth,
  keyText,
  kinds,
  textOnlyType,
  error,
  onChange,
  onCommit,
  ...box
}: JsonTreeEditRowProps) {
  const { t } = useI18n();
  const keyRef = useRef<HTMLInputElement>(null);
  const valueRef = useRef<HTMLInputElement>(null);
  const focusedKind = useRef<NodeKind | null>(null);
  const message = error?.text(t);
  const keyInvalid = error !== null && isKeyError(error);
  const hasText = textOnlyType === null && hasTextInput(edit.kind);

  useLayoutEffect(() => {
    if (focusedKind.current === edit.kind) return;
    const keyFirst = focusedKind.current === null && edit.adding;
    focusedKind.current = edit.kind;
    const inputs = [valueRef.current, keyRef.current];
    (keyFirst ? inputs.reverse() : inputs).find((input) => input !== null)?.focus({ preventScroll: true });
  }, [edit.kind, edit.adding]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || !(event.target instanceof HTMLInputElement) || event.nativeEvent.isComposing) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    onCommit();
  };

  // Clicking the type picker must not take the focus from an input: that would read as leaving the row.
  const onMouseDown = (event: MouseEvent) => {
    if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
  };

  return (
    <div
      id={box.id}
      role="treeitem"
      aria-level={depth + 1}
      aria-selected
      data-editing
      onKeyDown={onKeyDown}
      onMouseDown={onMouseDown}
      style={boxStyle(box, depth)}
      className="absolute inset-x-0 flex items-center gap-[6px] font-mono text-data select-none"
    >
      <span className="shrink-0 w-[16px]" />
      {edit.key === null ? (
        <span className={keyClass(depth)} title={keyText}>
          {keyText}
        </span>
      ) : (
        <input
          ref={keyRef}
          type="text"
          {...PLAIN_TEXT}
          value={edit.key}
          onChange={(event) => onChange({ ...edit, key: event.target.value })}
          aria-label={t('table.json.keyLabel')}
          placeholder={t('table.json.keyLabel')}
          aria-invalid={keyInvalid || undefined}
          title={keyInvalid ? message : undefined}
          className={`${inputClass(keyInvalid)} shrink-0 max-w-[30%] min-w-[80px] placeholder-muted-foreground`}
        />
      )}
      {depth > 0 && <span className="shrink-0 text-muted-foreground">:</span>}
      {textOnlyType === null && (
        <Select
          variant="cell"
          className="relative shrink-0 w-[12em] h-full"
          value={edit.kind}
          options={kinds.map(({ kind, label }) => ({ value: kind, label }))}
          onChange={(kind) => onChange({ ...edit, kind })}
          searchable={kinds.length > 8}
          // It hands the focus to the tree as it closes; the edit goes on in its input.
          onOpenChange={(pickerOpen) => {
            if (!pickerOpen) (valueRef.current ?? keyRef.current)?.focus({ preventScroll: true });
          }}
          aria-label={t('table.json.typeLabel')}
        />
      )}
      <div className="relative flex-1 min-w-[160px] h-full flex items-center">
        {textOnlyType !== null && (
          <span className="truncate text-muted-foreground font-sans">{t('table.json.editInText', { type: textOnlyType })}</span>
        )}
        {hasText && (
          <input
            ref={valueRef}
            type="text"
            {...PLAIN_TEXT}
            value={edit.text}
            onChange={(event) => onChange({ ...edit, text: event.target.value })}
            aria-label={t('table.json.valueLabel')}
            aria-invalid={(error !== null && !keyInvalid) || undefined}
            title={keyInvalid ? undefined : message}
            className={inputClass(error !== null && !keyInvalid)}
          />
        )}
        {message !== undefined && (
          <span className="absolute inset-y-0 right-[4px] z-20 flex items-center max-w-[60%] pointer-events-none">
            <span
              role="alert"
              className="truncate px-[6px] py-[2px] rounded-[4px] bg-rose-500/15 text-rose-300 text-data-xs font-sans"
            >
              {message}
            </span>
          </span>
        )}
      </div>
    </div>
  );
}
