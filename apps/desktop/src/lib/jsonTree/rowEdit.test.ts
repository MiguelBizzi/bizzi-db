import { describe, expect, test } from 'bun:test';
import type { DocValue } from '@db/shared';
import { bsonFormat } from '../document/bsonFormat';
import { jsonFormat } from './format';
import { compactJson, parseJsonTree } from './parseJson';
import {
  applyRowEdit,
  committedPath,
  copyText,
  editsInText,
  isKeyError,
  rowEditError,
  startAdd,
  startEdit,
  type RowEdit,
} from './rowEdit';
import { valueAt } from './treeEdit';

const tree = parseJsonTree('{"a":1.10,"b":{"c":[1,2]},"s":"x"}');
const edit = (path: RowEdit['path'], change: Partial<RowEdit> = {}): RowEdit => ({
  ...startEdit(path, tree, jsonFormat),
  ...change,
});
const add = (path: RowEdit['path'], change: Partial<RowEdit> = {}): RowEdit => ({ ...startAdd(path, tree), ...change });
const errorKey = (row: RowEdit) => rowEditError(row, tree, jsonFormat)?.key;
const applied = (row: RowEdit) => compactJson(applyRowEdit(row, tree, jsonFormat));

describe('starting', () => {
  test('an edit holds the key, text and kind of the node', () => {
    expect(startEdit(['a'], tree, jsonFormat)).toEqual({ path: ['a'], adding: false, key: 'a', text: '1.10', kind: 'number' });
    expect(startEdit(['b', 'c', 0], tree, jsonFormat).key).toBeNull();
    expect(startEdit([], tree, jsonFormat)).toEqual({ path: [], adding: false, key: null, text: '', kind: 'object' });
  });

  test('a new field needs a key and a new item does not', () => {
    expect(startAdd(['b'], tree)).toEqual({ path: ['b'], adding: true, key: '', text: '', kind: 'string' });
    expect(startAdd(['b', 'c'], tree).key).toBeNull();
  });
});

describe('errors', () => {
  test('a taken key', () => {
    expect(errorKey(edit(['a'], { key: 'b' }))).toBe('document.edit.fieldTaken');
    expect(errorKey(add([], { key: 'a' }))).toBe('document.edit.fieldTaken');
  });

  test('an empty new key', () => {
    expect(errorKey(add([]))).toBe('document.edit.fieldNeedsName');
    expect(errorKey(edit(['a'], { key: '' }))).toBe('document.edit.fieldNeedsName');
  });

  test('text that is not a number', () => {
    expect(errorKey(edit(['a'], { text: 'abc' }))).toBe('table.json.errors.number');
  });

  test('tell the key input from the value input', () => {
    const error = (row: RowEdit) => isKeyError(rowEditError(row, tree, jsonFormat)!);
    expect([error(add([])), error(edit(['a'], { key: 'b' })), error(edit(['a'], { text: 'abc' }))]).toEqual([true, true, false]);
  });

  test('none for an unchanged or valid edit', () => {
    expect(rowEditError(edit(['a']), tree, jsonFormat)).toBeNull();
    expect(rowEditError(add(['b'], { key: 'new' }), tree, jsonFormat)).toBeNull();
  });
});

describe('applying', () => {
  test('changing only the key keeps the value identical and in place', () => {
    const next = applyRowEdit(edit(['a'], { key: 'z' }), tree, jsonFormat);
    expect(valueAt(next, ['z'])).toBe(valueAt(tree, ['a'])!);
    expect(compactJson(next)).toBe('{"z":1.10,"b":{"c":[1,2]},"s":"x"}');
    const container = applyRowEdit(edit(['b'], { key: 'z' }), tree, jsonFormat);
    expect(valueAt(container, ['z'])).toBe(valueAt(tree, ['b'])!);
  });

  test('without a change the tree is the same object', () => {
    for (const path of [[], ['a'], ['b'], ['b', 'c', 1], ['s']]) {
      expect(applyRowEdit(edit(path), tree, jsonFormat)).toBe(tree);
    }
  });

  test('changing the kind to object gives an empty object', () => {
    expect(applied(edit(['a'], { kind: 'object' }))).toBe('{"a":{},"b":{"c":[1,2]},"s":"x"}');
    expect(applied(edit(['b'], { kind: 'array' }))).toBe('{"a":1.10,"b":[],"s":"x"}');
  });

  test('picking another type and then the first one again keeps a container and a null', () => {
    const withNull = parseJsonTree('{"b":{"c":[1,2]},"n":null}');
    for (const path of [['b'], ['b', 'c'], ['n']]) {
      const row = { ...startEdit(path, withNull, jsonFormat), text: 'foo' };
      expect(valueAt(applyRowEdit(row, withNull, jsonFormat), path)).toBe(valueAt(withNull, path)!);
    }
  });

  test('key and value change together', () => {
    expect(applied(edit(['a'], { key: 'z', text: '2' }))).toBe('{"z":2,"b":{"c":[1,2]},"s":"x"}');
  });

  test('adds a field and an item', () => {
    expect(applied(add([], { key: '__proto__', text: 'v' }))).toBe('{"a":1.10,"b":{"c":[1,2]},"s":"x","__proto__":"v"}');
    expect(applied(add(['b', 'c'], { text: '3', kind: 'number' }))).toBe('{"a":1.10,"b":{"c":[1,2,3]},"s":"x"}');
  });
});

describe('values the inline input cannot hold', () => {
  const doc: DocValue = {
    t: 'object',
    entries: [
      ['bin', { t: 'binary', base64: 'AA==', subtype: 0 }],
      ['lines', { t: 'string', v: 'one\r\ntwo' }],
      ['line', { t: 'string', v: 'one' }],
    ],
  };

  test('are edited in Text: types without a kind, and strings with line breaks', () => {
    expect(doc.t === 'object' && doc.entries.map(([, value]) => editsInText(value, bsonFormat))).toEqual([true, true, false]);
  });

  test('keep their value when the field is renamed', () => {
    for (const key of ['bin', 'lines']) {
      const row = { ...startEdit([key], doc, bsonFormat), key: 'z' };
      expect(rowEditError(row, doc, bsonFormat)).toBeNull();
      expect(valueAt(applyRowEdit(row, doc, bsonFormat), ['z'])).toBe(valueAt(doc, [key])!);
    }
  });
});

test('committedPath names the node after the edit', () => {
  expect(committedPath(edit(['b', 'c', 1]), tree)).toEqual(['b', 'c', 1]);
  expect(committedPath(edit(['b'], { key: 'z' }), tree)).toEqual(['z']);
  expect(committedPath(add(['b'], { key: 'z' }), tree)).toEqual(['b', 'z']);
  expect(committedPath(add(['b', 'c']), tree)).toEqual(['b', 'c', 2]);
});

test('a string is copied without quotes and the rest as formatted text', () => {
  expect(copyText({ t: 'string', v: 'a "b"' }, jsonFormat)).toBe('a "b"');
  expect(copyText({ t: 'double', v: '1.10' }, jsonFormat)).toBe('1.10');
  expect(copyText(parseJsonTree('{"a":[1]}'), jsonFormat)).toBe('{\n  "a": [\n    1\n  ]\n}');
});
