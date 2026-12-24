import { describe, expect, test } from 'bun:test';
import { flattenTree, treeKey } from '../document/docTree';
import { parseJsonTree } from './parseJson';
import { treeKeyAction } from './treeKeys';

// 0 root, 1 a (open), 2 a.b, 3 a.c (closed), 4 d
const rows = flattenTree([parseJsonTree('{"a":{"b":1,"c":[1]},"d":2}')], new Set([treeKey(0, ['a'])]));
const move = (index: number) => ({ kind: 'move', index });

describe('treeKeyAction', () => {
  test('the fixture shows the rows the cases below name', () => {
    expect(rows.map((row) => row.key).slice(1)).toEqual(['a', 'b', 'c', 'd']);
  });

  test.each([
    ['ArrowDown', 0, move(1)],
    ['ArrowDown', 4, move(4)],
    ['ArrowUp', 4, move(3)],
    ['ArrowUp', 0, move(0)],
    ['Home', 3, move(0)],
    ['End', 1, move(4)],
    ['ArrowRight', 3, { kind: 'toggle' }],
    ['ArrowRight', 1, move(2)],
    ['ArrowRight', 2, null],
    ['ArrowLeft', 1, { kind: 'toggle' }],
    ['ArrowLeft', 3, move(1)],
    ['ArrowLeft', 4, move(0)],
    ['Enter', 2, { kind: 'edit' }],
    ['Delete', 2, { kind: 'remove' }],
    ['Backspace', 2, { kind: 'remove' }],
    ['a', 2, null],
    ['Escape', 2, null],
    ['Tab', 2, null],
  ] as const)('%s on row %i', (key, index, expected) => {
    expect(treeKeyAction(key, rows, index)).toEqual(expected);
  });

  test('a closed root has no parent to move to', () => {
    const closed = flattenTree([parseJsonTree('{"a":1}')], new Set([treeKey(0, [])]));
    expect(treeKeyAction('ArrowLeft', closed, 0)).toBeNull();
  });

  test('without rows every key is ignored', () => {
    expect(treeKeyAction('ArrowDown', [], 0)).toBeNull();
  });
});
