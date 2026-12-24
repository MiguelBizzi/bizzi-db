import type { DocValue } from '@db/shared';
import { treeKey, type TreePath, type TreeRow } from '../document/docTree';
import { sameTree, valueAt } from './treeEdit';

function isWithin(path: TreePath, ancestor: TreePath): boolean {
  return ancestor.length <= path.length && ancestor.every((segment, i) => segment === path[i]);
}

export function pathAfterRename(path: TreePath, renamed: TreePath, key: string): TreePath {
  if (renamed.length === 0 || !isWithin(path, renamed)) return path;
  return [...renamed.slice(0, -1), key, ...path.slice(renamed.length)];
}

/** `null` for the removed node and what was in it. Later array items move up by one. */
export function pathAfterRemove(path: TreePath, removed: TreePath): TreePath | null {
  if (isWithin(path, removed)) return null;
  const at = removed.length - 1;
  const index = removed[at];
  const segment = path[at];
  if (typeof index !== 'number' || typeof segment !== 'number' || segment < index) return path;
  if (!isWithin(path, removed.slice(0, at))) return path;
  return [...path.slice(0, at), segment - 1, ...path.slice(at + 1)];
}

/** The next sibling, else the previous one, else the parent, as a path in the tree without `removed`. */
export function neighborAfterRemove(tree: DocValue, removed: TreePath): TreePath {
  const parentPath = removed.slice(0, -1);
  const segment = removed.at(-1);
  const parent = valueAt(tree, parentPath);
  const siblings: TreePath =
    parent?.t === 'object' ? parent.entries.map(([key]) => key) : parent?.t === 'array' ? parent.items.map((_, i) => i) : [];
  const at = siblings.findIndex((sibling) => sibling === segment);
  const neighbor = siblings[at + 1] ?? siblings[at - 1];
  if (neighbor === undefined) return parentPath;
  return pathAfterRemove([...parentPath, neighbor], removed) ?? parentPath;
}

export function remapToggled(
  toggled: ReadonlySet<string>,
  move: (path: TreePath) => TreePath | null,
): ReadonlySet<string> {
  const next = new Set<string>();
  for (const id of toggled) {
    const path = move((JSON.parse(id) as TreePath).slice(1));
    if (path) next.add(treeKey(0, path));
  }
  return next;
}

export function toggle(toggled: ReadonlySet<string>, path: TreePath): ReadonlySet<string> {
  const next = new Set(toggled);
  const id = treeKey(0, path);
  if (!next.delete(id)) next.add(id);
  return next;
}

export interface SearchToggles {
  query: string;
  toggled: ReadonlySet<string>;
}

/** What was toggled in one search does not apply to the next one. */
export function togglesForQuery(current: SearchToggles, query: string): SearchToggles {
  return current.query === query ? current : { query, toggled: new Set() };
}

/** In a tree that was edited as text, a node closed before may hold a new match. */
export function togglesForTree(current: SearchToggles, left: DocValue | null, back: DocValue | null): SearchToggles {
  return left && back && sameTree(left, back) ? current : { ...current, toggled: new Set() };
}

/** Opens a node and its parents, outside a search: there only the root starts open. */
export function openTo(toggled: ReadonlySet<string>, path: TreePath): ReadonlySet<string> {
  const next = new Set(toggled);
  next.delete(treeKey(0, []));
  for (let length = 1; length <= path.length; length++) next.add(treeKey(0, path.slice(0, length)));
  return next;
}

/** The node's row, or that of its nearest visible parent; -1 without rows. */
export function activeRowIndex(rows: readonly TreeRow[], path: TreePath): number {
  for (let length = path.length; length >= 0; length--) {
    const wanted = path.slice(0, length);
    const index = rows.findIndex((row) => row.path.length === length && isWithin(row.path, wanted));
    if (index !== -1) return index;
  }
  return -1;
}

/** Where the row of a new child is drawn: after everything shown in its container. */
export function addRowIndex(rows: readonly TreeRow[], container: TreePath): number {
  let index = activeRowIndex(rows, container) + 1;
  while (index < rows.length && rows[index].depth > container.length) index++;
  return index;
}

/** The rows to mount: the window, plus `pinned` ones that must keep their focus or id outside it. */
export function mountedRows(start: number, end: number, count: number, pinned: readonly number[]): number[] {
  const mounted = new Set(pinned.filter((index) => index >= 0 && index < count));
  for (let index = start; index < Math.min(end, count); index++) mounted.add(index);
  return [...mounted].sort((a, b) => a - b);
}

/** A locked node locks what is in it, except the root: its fields have their own answer. */
export function isPathLocked(path: TreePath, isLocked: ((path: TreePath) => boolean) | undefined): boolean {
  if (!isLocked) return false;
  if (path.length === 0) return isLocked(path);
  return path.some((_, i) => isLocked(path.slice(0, i + 1)));
}
