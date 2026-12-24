import { describe, expect, test } from 'bun:test';
import { MessageError } from '../messageError';
import { jsonFormat } from './format';
import { parseJsonTree, TreeParseError } from './parseJson';

describe('jsonFormat', () => {
  test('text values are staged as text, keeping their layout', () => {
    const edited = parseJsonTree('{"a":2}');
    expect(jsonFormat.fromTree(edited, '{"a": 1}')).toBe('{"a":2}');
    expect(jsonFormat.fromTree(edited, '{"a": 1}\n')).toBe('{"a":2}');
    expect(jsonFormat.fromTree(edited, '{\n  "a": 1\n}')).toBe('{\n  "a": 2\n}');
  });

  test('object values are staged as objects', () =>
    expect(jsonFormat.fromTree(parseJsonTree('{"a":2}'), { a: 1 })).toEqual({ a: 2 }));

  test('a number JavaScript cannot hold is refused for object values only', () => {
    const tree = parseJsonTree('{"a":9007199254740993}');
    expect(() => jsonFormat.fromTree(tree, { a: 1 })).toThrow('9007199254740993');
    expect(() => jsonFormat.fromTree(tree, { a: 1 })).toThrow(MessageError);
    expect(jsonFormat.fromTree(tree, '{"a":1}')).toBe('{"a":9007199254740993}');
    expect(jsonFormat.fromTree(parseJsonTree('{"a":1.10}'), {})).toEqual({ a: 1.1 });
  });

  test.each(['0', '-0', '0.00', '100', '1.5E3', '1e21', '0.0000001', '-2.50', '9007199254740992'])(
    '%s is the number JavaScript holds',
    (number) => {
      expect(jsonFormat.fromTree(parseJsonTree(`[${number}]`), [])).toEqual([Number(number)]);
    },
  );

  test.each(['1e400', '1e-400', '0.1000000000000000000001', '12345678901234567890'])('%s is refused', (number) => {
    expect(() => jsonFormat.fromTree(parseJsonTree(`[${number}]`), [])).toThrow(number);
  });

  test('toTree reads text and objects', () => {
    expect(jsonFormat.toTree('{"a":1}')).toEqual(parseJsonTree('{"a":1}'));
    expect(jsonFormat.toTree({ a: 1 })).toEqual(parseJsonTree('{"a":1}'));
    expect(() => jsonFormat.toTree('{')).toThrow(TreeParseError);
  });

  test('rawText is the string itself, or an object as pretty JSON', () => {
    expect(jsonFormat.rawText('{oops')).toBe('{oops');
    expect(jsonFormat.rawText({ a: 1 })).toBe('{\n  "a": 1\n}');
  });

  test('formatText has the layout of JSON.stringify and parseText reads it back', async () => {
    const value = { a: [1, {}, []], b: 'x' };
    const text = jsonFormat.formatText(jsonFormat.toTree(value));
    expect(text).toBe(JSON.stringify(value, null, 2));
    expect(await jsonFormat.parseText(text)).toEqual(jsonFormat.toTree(value));
    await expect(jsonFormat.parseText('{')).rejects.toBeInstanceOf(TreeParseError);
  });

  test('mayBeRounded flags large integers in object values', () => {
    const rounded = (value: unknown) => jsonFormat.mayBeRounded(value, jsonFormat.toTree(value));
    expect(rounded({ a: 2 ** 53 + 2 })).toBe(true);
    expect(rounded({ a: [{ b: -(2 ** 53) }] })).toBe(true);
    expect(rounded({ a: String(2 ** 53 + 2) })).toBe(false);
    expect(rounded('{"a":9007199254740994}')).toBe(false);
    expect(rounded({ a: 1.5, b: 2 ** 53 - 1 })).toBe(false);
  });

  test('readValue reads text as the chosen kind', () => {
    expect(() => jsonFormat.readValue('1.', 'number')).toThrow('Enter a number');
    expect(jsonFormat.readValue('-1.5e3', 'number')).toEqual({ t: 'double', v: '-1.5e3' });
    expect(() => jsonFormat.readValue('x', 'bool')).toThrow(MessageError);
    expect(jsonFormat.readValue('true', 'bool')).toEqual({ t: 'bool', v: true });
    expect(jsonFormat.readValue(' a ', 'string')).toEqual({ t: 'string', v: ' a ' });
    expect(jsonFormat.readValue('x', 'null')).toEqual({ t: 'null' });
    expect(jsonFormat.readValue('', 'object')).toEqual({ t: 'object', entries: [] });
    expect(jsonFormat.readValue('', 'array')).toEqual({ t: 'array', items: [] });
  });

  test('labels and kinds follow JSON', () => {
    const tree = jsonFormat.toTree(['s', 1, true, null, {}, []]);
    const items = tree.t === 'array' ? tree.items : [];
    expect(items.map(jsonFormat.typeLabel)).toEqual(['String', 'Number', 'Boolean', 'Null', 'Object', 'Array']);
    expect(items.map(jsonFormat.kindOf)).toEqual(['string', 'number', 'bool', 'null', 'object', 'array']);
    expect(jsonFormat.kinds.map((k) => k.label)).toEqual(['String', 'Number', 'Boolean', 'Null', 'Object', 'Array']);
    expect(jsonFormat.title).toBe('table.json.titleInspector');
  });
});
