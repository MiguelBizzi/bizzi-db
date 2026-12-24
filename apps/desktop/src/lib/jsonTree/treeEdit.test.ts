import { describe, expect, test } from 'bun:test';
import type { DocValue } from '@db/shared';
import { DocEditError } from '../document/docEdit';
import { compactJson, parseJsonTree } from './parseJson';
import { addEntry, addItem, removeAt, renameKey, sameTree, setAt, valueAt } from './treeEdit';

const source = '{"user":{"name":"Ada","age":36},"tags":["a","b","c"],"n":10}';
const root = parseJsonTree(source);
const str = (v: string): DocValue => ({ t: 'string', v });

describe('valueAt', () => {
  test('follows keys and indexes', () => {
    expect(valueAt(root, [])).toBe(root);
    expect(valueAt(root, ['user', 'name'])).toEqual(str('Ada'));
    expect(valueAt(root, ['tags', 2])).toEqual(str('c'));
  });
  test('is undefined off the tree', () => {
    expect(valueAt(root, ['nope'])).toBeUndefined();
    expect(valueAt(root, ['tags', 3])).toBeUndefined();
    expect(valueAt(root, ['n', 'x'])).toBeUndefined();
  });
});

describe('setAt', () => {
  test('leaves the original unchanged and shares untouched branches', () => {
    const next = setAt(root, ['user', 'name'], str('Grace'));
    expect(compactJson(next)).toBe(source.replace('Ada', 'Grace'));
    expect(compactJson(root)).toBe(source);
    expect(valueAt(next, ['tags'])).toBe(valueAt(root, ['tags'])!);
    expect(valueAt(next, ['user', 'age'])).toBe(valueAt(root, ['user', 'age'])!);
  });
  test('replaces an array item and the root', () => {
    expect(compactJson(setAt(root, ['tags', 1], str('z')))).toBe(source.replace('"b"', '"z"'));
    expect(setAt(root, [], str('z'))).toEqual(str('z'));
  });
  test('a path off the tree changes nothing', () => {
    expect(setAt(root, ['nope', 'x'], str('z'))).toBe(root);
    expect(setAt(root, ['tags', 9], str('z'))).toBe(root);
  });
});

describe('renameKey', () => {
  test('keeps the position of the entry', () => {
    expect(compactJson(renameKey(root, ['user'], 'person'))).toBe(source.replace('"user"', '"person"'));
    expect(compactJson(renameKey(root, ['user', 'name'], '__proto__'))).toBe(source.replace('"name"', '"__proto__"'));
  });
  test('the same name changes nothing', () => {
    expect(renameKey(root, ['user'], 'user')).toBe(root);
    const unnamed = parseJsonTree('{"":1}');
    expect(renameKey(unnamed, [''], '')).toBe(unnamed);
  });
  test('refuses the name of a sibling', () => {
    expect(() => renameKey(root, ['user', 'name'], 'age')).toThrow(DocEditError);
    expect(() => renameKey(root, ['user', 'name'], 'age')).toThrow('age is already a field.');
  });
  test('refuses an empty name', () => {
    expect(() => renameKey(root, ['user'], '')).toThrow('New fields need a name.');
  });
});

describe('addEntry', () => {
  test('appends to an object', () => {
    expect(compactJson(addEntry(root, ['user'], 'city', str('x')))).toBe(source.replace('36}', '36,"city":"x"}'));
    expect(compactJson(addEntry(root, [], 'z', { t: 'null' }))).toBe(source.replace('10}', '10,"z":null}'));
  });
  test('refuses an empty or taken name', () => {
    expect(() => addEntry(root, ['user'], '', str('x'))).toThrow('New fields need a name.');
    expect(() => addEntry(root, ['user'], 'name', str('x'))).toThrow('name is already a field.');
  });
});

describe('addItem', () => {
  test('appends to an array', () => {
    expect(compactJson(addItem(root, ['tags'], str('d')))).toBe(source.replace('"c"]', '"c","d"]'));
  });
});

describe('removeAt', () => {
  test('shifts the rest of an array', () => {
    const next = removeAt(root, ['tags', 0]);
    expect(compactJson(next)).toBe(source.replace('"a",', ''));
    expect(valueAt(next, ['tags', 0])).toEqual(str('b'));
    expect(valueAt(root, ['tags', 0])).toEqual(str('a'));
  });
  test('removes a field', () => {
    expect(compactJson(removeAt(root, ['user', 'name']))).toBe(source.replace('"name":"Ada",', ''));
  });
  test('the root and missing paths stay', () => {
    expect(removeAt(root, [])).toBe(root);
    expect(removeAt(root, ['nope'])).toBe(root);
    expect(removeAt(root, ['tags', 9])).toBe(root);
  });
});

describe('sameTree', () => {
  test('equal trees built separately', () => {
    expect(sameTree(root, parseJsonTree(source))).toBe(true);
  });
  test('a different scalar', () => {
    expect(sameTree(root, parseJsonTree(source.replace('Ada', 'Bob')))).toBe(false);
  });
  test('a different scalar type with the same text', () => {
    expect(sameTree(root, parseJsonTree(source.replace('10', '"10"')))).toBe(false);
    expect(sameTree({ t: 'int32', v: '1' }, { t: 'double', v: '1' })).toBe(false);
  });
  test('a different key order', () => {
    expect(sameTree(parseJsonTree('{"a":1,"b":2}'), parseJsonTree('{"b":2,"a":1}'))).toBe(false);
  });
  test('a different length', () => {
    expect(sameTree(parseJsonTree('[1,2]'), parseJsonTree('[1]'))).toBe(false);
    expect(sameTree(parseJsonTree('[1]'), parseJsonTree('[1,2]'))).toBe(false);
    expect(sameTree(parseJsonTree('{"a":1}'), parseJsonTree('{"a":1,"b":2}'))).toBe(false);
  });
});
