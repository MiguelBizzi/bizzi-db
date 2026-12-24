import { describe, expect, test } from 'bun:test';
import { flattenTree, treeKey, type TreePath } from '../document/docTree';
import { parseJsonTree } from './parseJson';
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
  togglesForTree,
} from './treeView';

const keys = (...paths: TreePath[]) => new Set(paths.map((path) => treeKey(0, path)));
const tree = parseJsonTree('{"a":{"b":1,"c":[1,2,3]},"d":2}');

describe('paths after a tree change', () => {
  test('renaming moves the node and everything in it', () => {
    expect(pathAfterRename(['a', 'c', 0], ['a'], 'z')).toEqual(['z', 'c', 0]);
    expect(pathAfterRename(['a'], ['a'], 'z')).toEqual(['z']);
    expect(pathAfterRename(['ab', 'c'], ['a'], 'z')).toEqual(['ab', 'c']);
  });

  test('removing an item shifts the ones after it and forgets what was in it', () => {
    expect(pathAfterRemove(['c', 2, 'x'], ['c', 1])).toEqual(['c', 1, 'x']);
    expect(pathAfterRemove(['c', 0], ['c', 1])).toEqual(['c', 0]);
    expect(pathAfterRemove(['c', 1, 'x'], ['c', 1])).toBeNull();
    expect(pathAfterRemove(['c'], ['c', 1])).toEqual(['c']);
    expect(pathAfterRemove(['d', 2], ['c', 1])).toEqual(['d', 2]);
  });

  test('removing a field leaves its siblings alone', () => {
    expect(pathAfterRemove(['b'], ['a'])).toEqual(['b']);
  });

  test('toggled nodes follow their paths', () => {
    const next = remapToggled(keys(['c', 1], ['c', 2], ['d']), (path) => pathAfterRemove(path, ['c', 1]));
    expect(next).toEqual(keys(['c', 1], ['d']));
  });
});

describe('neighborAfterRemove', () => {
  test.each([
    [['a', 'c', 0], ['a', 'c', 0]],
    [['a', 'c', 2], ['a', 'c', 1]],
    [['a'], ['d']],
    [['d'], ['a']],
  ] as [TreePath, TreePath][])('%j → %j', (removed, expected) => {
    expect(neighborAfterRemove(tree, removed)).toEqual(expected);
  });

  test('the last child gives way to its parent', () => {
    expect(neighborAfterRemove(parseJsonTree('{"a":[1]}'), ['a', 0])).toEqual(['a']);
  });
});

describe('toggled nodes', () => {
  test('toggle flips one node without touching the given set', () => {
    const before = keys(['a']);
    expect(toggle(before, ['a'])).toEqual(new Set());
    expect(toggle(before, ['d'])).toEqual(keys(['a'], ['d']));
    expect(before).toEqual(keys(['a']));
  });

  test('openTo opens the node, its parents and a closed root', () => {
    const open = openTo(keys([]), ['a', 'c']);
    expect(flattenTree([tree], open).map((row) => row.key).slice(1)).toEqual(['a', 'b', 'c', '0', '1', '2', 'd']);
    expect(openTo(open, ['a'])).toEqual(open);
  });
});

test('toggles made in a search are gone once the query changes, even back to the same one', () => {
  const inA = { query: 'a', toggled: keys(['a']) };
  expect(togglesForQuery(inA, 'a')).toBe(inA);
  const inAb = togglesForQuery(inA, 'ab');
  expect(inAb).toEqual({ query: 'ab', toggled: new Set() });
  expect(togglesForQuery(inAb, 'a').toggled).toEqual(new Set());
});

describe('search toggles after a trip through Text', () => {
  const closed = { query: 'x', toggled: keys(['a']) };

  test('stay when the same tree comes back, read again or not', () => {
    expect(togglesForTree(closed, tree, tree)).toBe(closed);
    expect(togglesForTree(closed, tree, parseJsonTree('{ "a": {"b": 1, "c": [1, 2, 3]}, "d": 2 }'))).toBe(closed);
  });

  test('are gone when another tree comes back, so they cannot hide a new match', () => {
    const edited = parseJsonTree('{"a":{"b":1,"c":[1,2,3],"x":1},"d":2}');
    expect(togglesForTree(closed, tree, edited)).toEqual({ query: 'x', toggled: new Set() });
    expect(togglesForTree(closed, null, tree)).toEqual({ query: 'x', toggled: new Set() });
  });
});

describe('rows', () => {
  const rows = flattenTree([tree], keys(['a']));

  test('the active row is the node, or its nearest visible parent', () => {
    expect(activeRowIndex(rows, ['d'])).toBe(4);
    expect(activeRowIndex(rows, ['a', 'c', 1])).toBe(3);
    expect(activeRowIndex(rows, ['gone', 'x'])).toBe(0);
    expect(activeRowIndex([], [])).toBe(-1);
  });

  test('a new row goes after everything in its container', () => {
    expect(addRowIndex(rows, [])).toBe(5);
    expect(addRowIndex(rows, ['a'])).toBe(4);
    expect(addRowIndex(rows, ['a', 'c'])).toBe(4);
  });

  test('pinned rows stay mounted outside the window, in order and once', () => {
    expect(mountedRows(2, 5, 9, [7, 0, 3])).toEqual([0, 2, 3, 4, 7]);
    expect(mountedRows(0, 40, 2, [-1, 5])).toEqual([0, 1]);
  });
});

test('a lock covers what is inside the node, but a locked root only covers itself', () => {
  const id = (path: TreePath) => path.length === 1 && path[0] === '_id';
  expect([isPathLocked(['_id'], id), isPathLocked(['_id', 'x'], id), isPathLocked(['a'], id)]).toEqual([true, true, false]);
  const root = (path: TreePath) => path.length === 0;
  expect([isPathLocked([], root), isPathLocked(['a'], root)]).toEqual([true, false]);
  expect(isPathLocked(['a'], undefined)).toBe(false);
});
