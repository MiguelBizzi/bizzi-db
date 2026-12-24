import type { DocValue } from '@db/shared';
import { DocEditError } from '../document/docEdit';
import { formatEditable, type TreePath } from '../document/docTree';

export function valueAt(root: DocValue, path: TreePath): DocValue | undefined {
  let value: DocValue | undefined = root;
  for (const segment of path) {
    if (value?.t === 'object' && typeof segment === 'string') {
      value = value.entries.find(([k]) => k === segment)?.[1];
    } else if (value?.t === 'array' && typeof segment === 'number') {
      value = value.items[segment];
    } else {
      return undefined;
    }
  }
  return value;
}

export function setAt(root: DocValue, path: TreePath, value: DocValue): DocValue {
  if (path.length === 0) return value;
  const [segment, ...rest] = path;
  const current = valueAt(root, [segment]);
  if (current === undefined) return root;
  const next = setAt(current, rest, value);
  if (next === current) return root;
  if (root.t === 'object') {
    return { t: 'object', entries: root.entries.map((entry) => (entry[0] === segment ? [entry[0], next] : entry)) };
  }
  if (root.t === 'array') {
    return { t: 'array', items: root.items.map((item, i) => (i === segment ? next : item)) };
  }
  return root;
}

function checkName(taken: [string, DocValue][], name: string): void {
  if (name === '') throw new DocEditError('document.edit.fieldNeedsName');
  if (taken.some(([k]) => k === name)) throw new DocEditError('document.edit.fieldTaken', { name });
}

export function renameKey(root: DocValue, path: TreePath, key: string): DocValue {
  const parentPath = path.slice(0, -1);
  const old = path[path.length - 1];
  const parent = valueAt(root, parentPath);
  if (parent?.t !== 'object' || old === key || valueAt(root, path) === undefined) return root;
  checkName(parent.entries, key);
  const entries = parent.entries.map((entry): [string, DocValue] => (entry[0] === old ? [key, entry[1]] : entry));
  return setAt(root, parentPath, { t: 'object', entries });
}

export function addEntry(root: DocValue, parent: TreePath, key: string, value: DocValue): DocValue {
  const target = valueAt(root, parent);
  if (target?.t !== 'object') return root;
  checkName(target.entries, key);
  return setAt(root, parent, { t: 'object', entries: target.entries.concat([[key, value]]) });
}

export function addItem(root: DocValue, parent: TreePath, value: DocValue): DocValue {
  const target = valueAt(root, parent);
  if (target?.t !== 'array') return root;
  return setAt(root, parent, { t: 'array', items: target.items.concat([value]) });
}

export function removeAt(root: DocValue, path: TreePath): DocValue {
  if (path.length === 0 || valueAt(root, path) === undefined) return root;
  const parentPath = path.slice(0, -1);
  const segment = path[path.length - 1];
  const parent = valueAt(root, parentPath);
  if (parent?.t === 'object') {
    return setAt(root, parentPath, { t: 'object', entries: parent.entries.filter(([k]) => k !== segment) });
  }
  if (parent?.t === 'array') {
    return setAt(root, parentPath, { t: 'array', items: parent.items.filter((_, i) => i !== segment) });
  }
  return root;
}

export function sameTree(a: DocValue, b: DocValue): boolean {
  if (a === b) return true;
  if (a.t === 'object') {
    return (
      b.t === 'object' &&
      a.entries.length === b.entries.length &&
      a.entries.every(([k, v], i) => k === b.entries[i][0] && sameTree(v, b.entries[i][1]))
    );
  }
  if (a.t === 'array') {
    return b.t === 'array' && a.items.length === b.items.length && a.items.every((v, i) => sameTree(v, b.items[i]));
  }
  return a.t === b.t && formatEditable(a) === formatEditable(b);
}
