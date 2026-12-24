import { describe, expect, test } from 'bun:test';
import type { DocValue } from '@db/shared';
import { treeKey, type TreePath } from '../document/docTree';
import { parseJsonTree } from './parseJson';
import { SEARCH_LIMIT, searchTree } from './treeSearch';

const root = parseJsonTree('{"user":{"name":"Ada","address":{"city":"Recife","zip":null}},"tags":["a","City"],"n":10}');
const found = (query: string) => [...(searchTree(root, query)?.matches ?? [])];
const at = (...path: TreePath) => treeKey(0, path);
const items = (count: number) => parseJsonTree(JSON.stringify(Array.from({ length: count }, () => 'x')));

describe('searchTree', () => {
  test('a blank query is no search', () => {
    expect(searchTree(root, '')).toBeNull();
    expect(searchTree(root, '   ')).toBeNull();
  });

  test('matches keys, values and paths, ignoring case', () => {
    expect(found('city')).toEqual([at('user', 'address', 'city'), at('tags', 1)]);
    expect(found('recife')).toEqual([at('user', 'address', 'city')]);
    expect(found('user.address.city')).toEqual([at('user', 'address', 'city')]);
    expect(found('$.user.addr')).toEqual([at('user', 'address')]);
    expect(found('tags[1]')).toEqual([at('tags', 1)]);
    expect(found('tags.1')).toEqual([at('tags', 1)]);
    expect(found('10')).toEqual([at('n')]);
  });

  test('a path match is the node itself, not everything below it', () => expect(found('user')).toEqual([at('user')]));

  test('a root array path starts at $', () => {
    const list = parseJsonTree('[{"id":7}]');
    expect([...searchTree(list, '$[0].id')!.matches]).toEqual([at(0, 'id')]);
  });

  test('brackets in a key or value are still found as typed', () => {
    const tree = parseJsonTree('{"a[0]":1,"b":"x[2]"}');
    expect([...searchTree(tree, 'a[0]')!.matches]).toEqual([at('a[0]')]);
    expect([...searchTree(tree, 'x[2]')!.matches]).toEqual([at('b')]);
  });

  test('a bare $. matches nothing yet', () => expect(found('$.')).toEqual([]));

  test('finds null values by the text the tree shows', () => expect(found('null')).toEqual([at('user', 'address', 'zip')]));

  test('finds values that have no editable text by what the tree shows', () => {
    const matchesOf = (value: DocValue, query: string) =>
      searchTree({ t: 'object', entries: [['v', value]] }, query)!.matches.size;
    expect(matchesOf({ t: 'regex', pattern: '^ab+c$', options: 'i' }, 'ab+c')).toBe(1);
    expect(matchesOf({ t: 'regex', pattern: `${'a'.repeat(200)}tail`, options: '' }, 'tail')).toBe(1);
    expect(matchesOf({ t: 'binary', subtype: 0, base64: 'AQID' }, 'aqid')).toBe(1);
    expect(matchesOf({ t: 'timestamp', seconds: 1700000000, increment: 3 }, '1700000000')).toBe(1);
    expect(matchesOf({ t: 'minKey' }, 'minkey')).toBe(1);
    expect(matchesOf({ t: 'maxKey' }, 'maxkey')).toBe(1);
    expect(matchesOf({ t: 'undefined' }, 'undefined')).toBe(1);
    expect(matchesOf({ t: 'other', ejson: '{"$code": "run()"}' }, 'run()')).toBe(1);
  });

  test('an empty string and containers do not match by displayed text', () => {
    const tree = parseJsonTree('{"a":"","b":{},"c":[]}');
    for (const query of ['""', '{}', '[]']) expect(searchTree(tree, query)!.matches.size).toBe(0);
  });

  test('a digits-only query skips array indexes', () => {
    const matchesOf = (json: string, query: string) => [...searchTree(parseJsonTree(json), query)!.matches];
    expect(matchesOf('[5,1,7]', '1')).toEqual([at(1)]);
    expect(matchesOf('[5,7,1]', '1')).toEqual([at(2)]);
    expect(matchesOf('{"10":"a","list":[5,7]}', '1')).toEqual([at('10')]);
    expect(matchesOf('[5,7]', '[1]')).toEqual([]);
    expect(matchesOf('{"list":[5,7]}', '[1]')).toEqual([at('list', 1)]);
  });

  test('lists every ancestor of a match', () => {
    expect([...searchTree(root, 'recife')!.ancestors].sort()).toEqual([at(), at('user'), at('user', 'address')].sort());
    expect(searchTree(root, 'nothing here')!.ancestors.size).toBe(0);
  });

  test('stops at the limit', () => {
    const result = searchTree(items(100_000), 'x')!;
    expect([result.matches.size, result.truncated]).toEqual([SEARCH_LIMIT, true]);
  });

  test('exactly as many matches as the limit is not truncated', () => {
    const result = searchTree(items(SEARCH_LIMIT), 'x')!;
    expect([result.matches.size, result.truncated]).toEqual([SEARCH_LIMIT, false]);
  });

  test('does not read past the limit', () => {
    const unreadable = {
      get t(): never {
        throw new Error('walked past the limit');
      },
    } as unknown as DocValue;
    const tree: DocValue = { t: 'array', items: [{ t: 'string', v: 'x' }, unreadable] };
    expect(searchTree(tree, 'x', 1)!.truncated).toBe(true);
  });

  test('searches a tree 500 levels deep', () => {
    const deep = parseJsonTree('['.repeat(500) + '"needle"' + ']'.repeat(500));
    const result = searchTree(deep, 'needle')!;
    expect([result.matches.size, result.ancestors.size]).toEqual([1, 500]);
  });
});
