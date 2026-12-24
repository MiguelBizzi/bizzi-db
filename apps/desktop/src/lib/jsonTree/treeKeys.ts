import type { TreeRow } from '../document/docTree';

export type TreeKeyAction = { kind: 'move'; index: number } | { kind: 'toggle' | 'edit' | 'remove' } | null;

function parentIndex(rows: readonly TreeRow[], index: number): number {
  let i = index - 1;
  while (i >= 0 && rows[i].depth >= rows[index].depth) i--;
  return i;
}

/** What a key does on the row at `index`; `null` when the key is not for the tree. */
export function treeKeyAction(key: string, rows: readonly TreeRow[], index: number): TreeKeyAction {
  const row = rows[index];
  if (!row) return null;
  const move = (to: number): TreeKeyAction => ({ kind: 'move', index: Math.max(0, Math.min(rows.length - 1, to)) });
  switch (key) {
    case 'ArrowDown':
      return move(index + 1);
    case 'ArrowUp':
      return move(index - 1);
    case 'Home':
      return move(0);
    case 'End':
      return move(rows.length - 1);
    case 'ArrowRight':
      if (!row.expandable) return null;
      return row.expanded ? move(index + 1) : { kind: 'toggle' };
    case 'ArrowLeft': {
      if (row.expanded) return { kind: 'toggle' };
      const parent = parentIndex(rows, index);
      return parent < 0 ? null : move(parent);
    }
    case 'Enter':
      return { kind: 'edit' };
    case 'Delete':
    case 'Backspace':
      return { kind: 'remove' };
    default:
      return null;
  }
}
