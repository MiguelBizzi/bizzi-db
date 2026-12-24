import type { DocValue } from '@db/shared';
import { previewText, treeKey, type TreePath } from '../document/docTree';
import { scalarText } from '../document/docEdit';

export const SEARCH_LIMIT = 1000;

/** Scalars with no editable text, so they match on what the tree shows. */
const SHOWN_TEXT_TYPES = new Set<DocValue['t']>([
  'null',
  'regex',
  'binary',
  'timestamp',
  'minKey',
  'maxKey',
  'undefined',
  'other',
]);

function valueText(value: DocValue): string {
  return SHOWN_TEXT_TYPES.has(value.t) ? previewText(value, Infinity) : scalarText(value);
}

export interface TreeSearch {
  /** `treeKey(0, path)` of each matching node. */
  matches: ReadonlySet<string>;
  ancestors: ReadonlySet<string>;
  /** The walk stopped at the limit with nodes left to read. */
  truncated: boolean;
}

/** Null for a blank query. Matches keys, scalar values and dotted or JSONPath-style paths. */
export function searchTree(root: DocValue, query: string, limit = SEARCH_LIMIT): TreeSearch | null {
  const text = query.trim().toLowerCase();
  if (text === '') return null;
  const pathText = text.replace(/\[(\d+)\]/g, '.$1').replace(/^\$\./, '');
  // A bare number would otherwise match every array index containing it.
  const digitsOnly = /^\d+$/.test(text);
  const matches = new Set<string>();
  const ancestors = new Set<string>();
  const path: TreePath = [];
  let truncated = false;

  const record = () => {
    matches.add(treeKey(0, path));
    for (let length = path.length - 1; length >= 0; length--) {
      const id = treeKey(0, path.slice(0, length));
      if (ancestors.has(id)) return;
      ancestors.add(id);
    }
  };

  const visit = (value: DocValue, segment: string, parentPath: string) => {
    if (matches.size >= limit) {
      truncated = true;
      return;
    }
    const key = segment.toLowerCase();
    const start = path.length > 1 ? parentPath.length + 1 : 0;
    const nodePath = path.length > 1 ? `${parentPath}.${key}` : key;
    let named = false;
    if (!(digitsOnly && typeof path[path.length - 1] === 'number')) {
      // `$.` normalizes to nothing, which every path would contain.
      const at = pathText === '' ? -1 : nodePath.lastIndexOf(pathText);
      // The key alone is checked too: brackets in a key are not index syntax.
      named = (at >= 0 && at + pathText.length > start) || key.includes(text);
    }
    if (named || valueText(value).toLowerCase().includes(text)) record();
    const child = (next: string | number, item: DocValue) => {
      path.push(next);
      visit(item, String(next), nodePath);
      path.pop();
    };
    if (value.t === 'object') {
      for (const [k, item] of value.entries) {
        child(k, item);
        if (truncated) return;
      }
    } else if (value.t === 'array') {
      for (let i = 0; i < value.items.length && !truncated; i++) child(i, value.items[i]);
    }
  };

  visit(root, '', '');
  return { matches, ancestors, truncated };
}
