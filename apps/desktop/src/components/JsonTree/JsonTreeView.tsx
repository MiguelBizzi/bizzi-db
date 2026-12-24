import {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type Ref,
} from 'react';
import { flushSync } from 'react-dom';
import { AnimatePresence } from 'motion/react';
import { jsonPath, type PathExpression } from '@db/database';
import type { DocValue } from '@db/shared';
import { useI18n, type T } from '../../i18n';
import { useAppearanceValue } from '../../lib/appearance/appearance';
import { writeClipboard } from '../../lib/dataExport';
import { flattenTree, treeKey, type TreePath, type TreeRow } from '../../lib/document/docTree';
import { documentRowHeight } from '../../lib/gridMetrics';
import type { TreeFormat } from '../../lib/jsonTree/format';
import {
  applyRowEdit,
  committedPath,
  copyText,
  editsInText,
  rowEditError,
  startAdd,
  startEdit,
  type RowEdit,
} from '../../lib/jsonTree/rowEdit';
import { removeAt, valueAt } from '../../lib/jsonTree/treeEdit';
import { treeKeyAction } from '../../lib/jsonTree/treeKeys';
import type { TreeSearch } from '../../lib/jsonTree/treeSearch';
import {
  activeRowIndex,
  addRowIndex,
  isPathLocked,
  mountedRows,
  neighborAfterRemove,
  openTo,
  pathAfterRemove,
  pathAfterRename,
  remapToggled,
  toggle,
  togglesForQuery,
  type SearchToggles,
} from '../../lib/jsonTree/treeView';
import { scrollTopToReveal } from '../../lib/selectList';
import { toast } from '../../lib/toast';
import { useGridWindow } from '../TableView/useGridWindow';
import { ContextMenu, type ContextMenuItem } from '../ui/ContextMenu';
import { JsonTreeEditRow, JsonTreeRow, type JsonTreeRowActions } from './JsonTreeRow';

const NO_COLUMNS = [0];
const NO_TOGGLES: ReadonlySet<string> = new Set();

export type TreeEditState = 'closed' | 'valid' | 'invalid';

export interface JsonTreeHandle {
  /** Applies the open edit. False, with the focus back in it, when it is not valid. */
  commitEdit: () => boolean;
  /** False when no edit was open. */
  cancelEdit: () => boolean;
}

/** What is expanded and active. The caller holds it, because Text takes the tree off the screen. */
export function useTreePlace(query: string) {
  const [toggled, setToggled] = useState<ReadonlySet<string>>(NO_TOGGLES);
  const [searchToggled, setSearchToggled] = useState<SearchToggles>({ query: '', toggled: NO_TOGGLES });
  // `reveal` scrolls to the row. Not for a click: a scroll closes the menu that the click may open.
  const [active, setActive] = useState<{ path: TreePath; reveal: boolean }>({ path: [], reveal: false });
  const queryToggles = togglesForQuery(searchToggled, query);
  if (queryToggles !== searchToggled) setSearchToggled(queryToggles);
  return { toggled, setToggled, searchToggled: queryToggles.toggled, setSearchToggled, active, setActive };
}

interface JsonTreeViewProps {
  ref?: Ref<JsonTreeHandle>;
  place: ReturnType<typeof useTreePlace>;
  tree: DocValue;
  format: TreeFormat;
  rootLabel: string;
  /** Must not change while an edit is open, or its row could be filtered out. */
  search: TreeSearch | null;
  query: string;
  readOnly: boolean;
  isLocked?: (path: TreePath) => boolean;
  pathExpressions: (path: TreePath, container: boolean) => PathExpression[];
  autoFocus: boolean;
  onTreeChange: (tree: DocValue) => void;
  onEditState: (state: TreeEditState) => void;
  /** A new node may not match the search, so adding one ends it. */
  onClearSearch: () => void;
}

/** The type picker's menu, search field included, is drawn in a portal. */
function inTypePicker(editRow: Element | null, target: Node): boolean {
  const listId = editRow?.querySelector('[aria-haspopup="listbox"]')?.getAttribute('aria-controls');
  const list = listId ? document.getElementById(listId) : null;
  return list?.parentElement?.contains(target) ?? false;
}

function copy(text: string, t: T) {
  writeClipboard(text).then(
    () => toast(t('ui.copy.copied')),
    () => toast.error(t('ui.copy.failed')),
  );
}

export function JsonTreeView({
  ref,
  place,
  tree,
  format,
  rootLabel,
  search,
  query,
  readOnly,
  isLocked,
  pathExpressions,
  autoFocus,
  onTreeChange,
  onEditState,
  onClearSearch,
}: JsonTreeViewProps) {
  const { t } = useI18n();
  const treeId = useId();
  const portRef = useRef<HTMLDivElement>(null);
  const { toggled, setToggled, searchToggled, setSearchToggled, active, setActive } = place;
  const [open, setOpen] = useState<{ edit: RowEdit; tree: DocValue } | null>(null);
  const [menu, setMenu] = useState<{ path: TreePath; x: number; y: number } | null>(null);

  // An edit belongs to the tree it was opened on: in another one its path may name another node.
  const edit = open && open.tree === tree && !readOnly ? open.edit : null;
  const error = useMemo(() => (edit ? rowEditError(edit, tree, format) : null), [edit, tree, format]);
  const editState: TreeEditState = !edit ? 'closed' : error ? 'invalid' : 'valid';

  const inSearch = search !== null;
  const shownToggles = inSearch ? searchToggled : toggled;
  const noMatches = inSearch && search.matches.size === 0;
  const rows = useMemo(
    () => (noMatches ? [] : flattenTree([tree], shownToggles, t, { rootLabel, search })),
    [noMatches, tree, shownToggles, t, rootLabel, search],
  );
  const activeIndex = useMemo(() => activeRowIndex(rows, active.path), [rows, active.path]);
  const addIndex = edit?.adding ? addRowIndex(rows, edit.path) : -1;
  const rowCount = rows.length + (addIndex === -1 ? 0 : 1);
  const editPath = edit && !edit.adding ? edit.path : null;
  const editIndex = editPath ? activeRowIndex(rows, editPath) : addIndex;
  const focusIndex = edit ? editIndex : activeIndex;

  const rowHeight = documentRowHeight(useAppearanceValue((preferences) => preferences.codeSize));
  const range = useGridWindow({
    portRef,
    rowCount,
    offsets: NO_COLUMNS,
    leadingWidth: 0,
    rowHeight,
    headerHeight: 0,
  });

  useLayoutEffect(() => {
    if (autoFocus) portRef.current?.focus({ preventScroll: true });
    // Only as the tree appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const revealFocus = () => {
    const port = portRef.current;
    if (!port || focusIndex < 0) return;
    port.scrollTop = scrollTopToReveal(focusIndex, {
      scrollTop: port.scrollTop,
      viewportHeight: port.clientHeight,
      rowHeight,
    });
  };

  useLayoutEffect(() => {
    if (active.reveal) revealFocus();
    // Once per move: rows that change later must not scroll the tree again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  const wasInSearch = useRef<boolean | null>(null);
  useLayoutEffect(() => {
    // As the tree appears, which is also on the way back from Text, and as a search ends.
    if (wasInSearch.current === null || (wasInSearch.current && !inSearch)) revealFocus();
    wasInSearch.current = inSearch;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inSearch]);

  useLayoutEffect(() => {
    onEditState(editState);
    return () => onEditState('closed');
  }, [editState, onEditState]);

  const editing = edit !== null;
  const wasEditing = useRef(false);
  useLayoutEffect(() => {
    const port = portRef.current;
    // The row that had the focus is gone, or the open edit has no input to take it.
    const lost = !document.activeElement || document.activeElement === document.body;
    if ((editing || wasEditing.current) && lost) port?.focus({ preventScroll: true });
    wasEditing.current = editing;
  }, [editing, edit?.kind]);

  const locked = (path: TreePath) => readOnly || isPathLocked(path, isLocked);

  const setShownToggles = (next: ReadonlySet<string>) => {
    if (inSearch) setSearchToggled({ query, toggled: next });
    else setToggled(next);
  };

  /** Keeps every expanded node on the same value once the tree changes around it. */
  const moveToggles = (move: (path: TreePath) => TreePath | null) => {
    setToggled((current) => remapToggled(current, move));
    setSearchToggled((current) => ({ ...current, toggled: remapToggled(current.toggled, move) }));
  };

  const commitEdit = (): boolean => {
    if (!edit) return true;
    if (error) return false;
    const next = applyRowEdit(edit, tree, format);
    // Whoever asked for the commit reads the draft right after it.
    flushSync(() => {
      setOpen(null);
      if (next === tree) return;
      const { path, key } = edit;
      if (!edit.adding && key !== null) moveToggles((toggledPath) => pathAfterRename(toggledPath, path, key));
      setActive({ path: committedPath(edit, tree), reveal: false });
      onTreeChange(next);
    });
    return true;
  };

  const focusEdit = () => {
    const row = portRef.current?.querySelector('[data-editing]');
    const input = row?.querySelector<HTMLInputElement>('[aria-invalid="true"]') ?? row?.querySelector('input');
    (input ?? portRef.current)?.focus();
  };

  const cancelEdit = (): boolean => {
    if (!edit) return false;
    setOpen(null);
    return true;
  };

  const beginEdit = (path: TreePath) => {
    if (edit || locked(path)) return;
    setActive({ path, reveal: true });
    setOpen({ edit: startEdit(path, tree, format), tree });
  };

  const beginAdd = (path: TreePath) => {
    if (edit) return;
    onClearSearch();
    setToggled(openTo(toggled, path));
    setActive({ path, reveal: true });
    setOpen({ edit: startAdd(path, tree), tree });
  };

  const remove = (path: TreePath) => {
    if (edit || path.length === 0 || locked(path)) return;
    moveToggles((toggledPath) => pathAfterRemove(toggledPath, path));
    setActive({ path: neighborAfterRemove(tree, path), reveal: true });
    onTreeChange(removeAt(tree, path));
    // The row, and the menu button that may have the focus, is about to go.
    portRef.current?.focus({ preventScroll: true });
  };

  const toggleRow = (row: TreeRow, reveal = false) => {
    // Closing a parent would hide an edit that is still open.
    if (edit) return;
    setActive({ path: row.path, reveal });
    setShownToggles(toggle(shownToggles, row.path));
  };

  const closeMenu = useCallback(() => setMenu(null), []);

  const actions: JsonTreeRowActions = {
    activate: (row) => {
      if (!edit) setActive({ path: row.path, reveal: false });
    },
    toggle: (row) => toggleRow(row),
    edit: (row) => beginEdit(row.path),
    openMenu: (row, x, y) => {
      if (edit) return;
      setActive({ path: row.path, reveal: false });
      setMenu({ path: row.path, x, y });
    },
    closeMenu,
  };

  const latest = useRef({ commitEdit, cancelEdit });
  latest.current = { commitEdit, cancelEdit };

  useImperativeHandle(
    ref,
    () => ({
      commitEdit: () => {
        const committed = latest.current.commitEdit();
        if (!committed) focusEdit();
        return committed;
      },
      cancelEdit: () => latest.current.cancelEdit(),
    }),
    [],
  );

  // Not a blur handler: WebKit does not focus a clicked button, so a blur does not tell where the click went.
  useEffect(() => {
    if (!editing) return;
    const leave = (event: Event) => {
      const target = event.target as Element;
      const port = portRef.current;
      const editRow = port?.querySelector('[data-editing]') ?? null;
      if (!port || editRow?.contains(target) || inTypePicker(editRow, target)) return;
      // The type picker hands the focus to the tree as it closes.
      if (event.type === 'focusin' && target === port) return;
      latest.current.commitEdit();
    };
    document.addEventListener('mousedown', leave, true);
    document.addEventListener('focusin', leave);
    return () => {
      document.removeEventListener('mousedown', leave, true);
      document.removeEventListener('focusin', leave);
    };
  }, [editing]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.target !== event.currentTarget || event.metaKey || event.ctrlKey || event.altKey) return;
    if (edit) {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      if (!commitEdit()) focusEdit();
      return;
    }
    const action = treeKeyAction(event.key, rows, activeIndex);
    if (!action) return;
    event.preventDefault();
    const row = rows[activeIndex];
    if (action.kind === 'move') setActive({ path: rows[action.index].path, reveal: true });
    else if (action.kind === 'toggle') toggleRow(row, true);
    else if (action.kind === 'edit') beginEdit(row.path);
    else remove(row.path);
  };

  // The menu key has the tree itself as its target.
  const onContextMenu = (event: MouseEvent) => {
    const row = rows[activeIndex];
    if (event.target !== event.currentTarget || !row) return;
    event.preventDefault();
    const rect = document.getElementById(rowId(activeIndex))?.getBoundingClientRect();
    if (rect) actions.openMenu(row, rect.left, rect.bottom);
  };

  const menuItems = (path: TreePath): ContextMenuItem[] => {
    const value = valueAt(tree, path);
    if (!value) return [];
    const container = value.t === 'object' || value.t === 'array';
    const key = path.at(-1);
    const items: ContextMenuItem[] = [
      { id: 'copy-value', label: t('table.json.copyValue'), onSelect: () => copy(copyText(value, format), t) },
    ];
    if (typeof key === 'string') {
      items.push({ id: 'copy-key', label: t('table.json.copyKey'), onSelect: () => copy(key, t) });
    }
    const jsonPathExpression = { label: 'JSONPath', text: jsonPath(path) }; // i18n-ignore: name of the path syntax
    const expressions = [jsonPathExpression, ...pathExpressions(path, container)];
    for (const { label, text } of expressions) {
      items.push({
        id: `copy-path-${label}`,
        label: t('table.json.copyPathAs', { format: label }),
        onSelect: () => copy(text, t),
      });
    }
    // A locked root still takes new fields: only what is in a locked field is out of reach.
    const changes: ContextMenuItem[] = [];
    if (container && !readOnly && (path.length === 0 || !locked(path))) {
      changes.push({
        id: 'add',
        label: t(value.t === 'object' ? 'table.json.addField' : 'table.json.addItem'),
        onSelect: () => beginAdd(path),
      });
    }
    if (!locked(path)) {
      changes.push({ id: 'edit', label: t('table.json.edit'), onSelect: () => beginEdit(path) });
      if (path.length > 0) {
        changes.push({ id: 'remove', label: t('table.json.remove'), danger: true, onSelect: () => remove(path) });
      }
    }
    return changes.length > 0 ? [...items, { id: 'changes', label: '', separator: true }, ...changes] : items;
  };

  const rowId = (index: number) => `${treeId}-${index}`;
  const menuKey = menu && treeKey(0, menu.path);
  const box = (index: number) => ({ id: rowId(index), top: index * rowHeight, height: rowHeight });

  const editRow = (index: number, current: RowEdit) => {
    const container = current.adding ? valueAt(tree, current.path) : undefined;
    const value = current.adding ? undefined : valueAt(tree, current.path);
    const newIndex = container?.t === 'array' ? String(container.items.length) : '';
    return (
      <JsonTreeEditRow
        key="edit"
        {...box(index)}
        edit={current}
        depth={current.path.length + (current.adding ? 1 : 0)}
        keyText={current.adding ? newIndex : String(current.path.at(-1) ?? rootLabel)}
        kinds={format.kinds}
        textOnlyType={value && editsInText(value, format) ? format.typeLabel(value) : null}
        error={error}
        onChange={(next) => setOpen({ edit: next, tree })}
        onCommit={() => {
          if (!commitEdit()) focusEdit();
        }}
      />
    );
  };

  return (
    <>
      <div
        ref={portRef}
        role="tree"
        tabIndex={0}
        aria-label={rootLabel}
        aria-activedescendant={focusIndex >= 0 ? rowId(focusIndex) : undefined}
        onKeyDown={onKeyDown}
        onContextMenu={onContextMenu}
        className="h-full overflow-auto outline-none"
      >
        {noMatches && (
          <div className="py-[48px] text-center text-data text-muted-foreground font-sans">{t('table.json.noMatches')}</div>
        )}
        <div className="relative" style={{ height: rowCount * rowHeight }}>
          {mountedRows(range.rowStart, range.rowEnd, rowCount, [focusIndex]).map((index) => {
            if (edit && index === editIndex) return editRow(index, edit);
            const row = rows[addIndex !== -1 && index > addIndex ? index - 1 : index];
            const id = treeKey(0, row.path);
            const container = row.value.t === 'object' || row.value.t === 'array';
            return (
              <JsonTreeRow
                // Not the path: a rename committed as the mouse goes down would replace the pressed row, and lose the click.
                key={row.position}
                {...box(index)}
                row={row}
                typeLabel={format.typeLabel(row.value)}
                active={!edit && index === activeIndex}
                menuOpen={menuKey === id}
                clickToEdit={!container && !locked(row.path)}
                actions={actions}
              />
            );
          })}
        </div>
      </div>
      <AnimatePresence>
        {menu && (
          <ContextMenu key={`${menu.x}:${menu.y}`} x={menu.x} y={menu.y} items={menuItems(menu.path)} onClose={closeMenu} />
        )}
      </AnimatePresence>
    </>
  );
}
