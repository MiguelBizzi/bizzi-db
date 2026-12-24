import { describe, expect, test } from 'bun:test';
import { translatorFor } from '../../i18n';
import { compactJson, parseJsonTree, TreeParseError } from './parseJson';

function failure(text: string): TreeParseError {
  try {
    parseJsonTree(text);
  } catch (error) {
    if (error instanceof TreeParseError) return error;
    throw error;
  }
  throw new Error(`parsed ${text}`);
}

describe('parseJsonTree', () => {
  const big = '{"id":9007199254740993,"price":1.10,"b":1,"a":2}';
  test('keeps digits and key order', () => expect(compactJson(parseJsonTree(big))).toBe(big));

  test('keeps __proto__ as a key', () =>
    expect(compactJson(parseJsonTree('{"__proto__":{"x":1}}'))).toBe('{"__proto__":{"x":1}}'));

  test('reads every kind of value', () => {
    expect(parseJsonTree(' {"s":"a\\u0041\\n","n":-1.5e+3,"t":true,"f":false,"z":null,"o":{},"l":[ ]}\r\n')).toEqual({
      t: 'object',
      entries: [
        ['s', { t: 'string', v: 'aA\n' }],
        ['n', { t: 'double', v: '-1.5e+3' }],
        ['t', { t: 'bool', v: true }],
        ['f', { t: 'bool', v: false }],
        ['z', { t: 'null' }],
        ['o', { t: 'object', entries: [] }],
        ['l', { t: 'array', items: [] }],
      ],
    });
  });

  test('reads a long string full of escapes', () => {
    const text = JSON.stringify('a\n'.repeat(200_000));
    expect(compactJson(parseJsonTree(text))).toBe(text);
  });

  test.each([
    ['{\n  "a": 1,\n  "b": \n}', 4],
    ['{\n  "a": 1,\n}', 3],
    ['{"a": 1,\n "a": 2}', 2],
    ['{"a": 01}', 1],
    ['{"a": "x\ny"}', 1],
    ['[1] 2', 1],
    ['', 1],
  ])('%j fails on line %d', (text, line) => {
    expect(failure(text).line).toBe(line);
  });

  test.each([
    ['', 'Line 1: the JSON ends too early'],
    ['{"a":1', 'Line 1: the JSON ends too early'],
    ['{"a" 1}', 'Line 1: expected :'],
    ['{"a":1 "b":2}', 'Line 1: expected ,'],
    ['[1}', 'Line 1: expected ]'],
    ['{a:1}', 'Line 1: expected "'],
    ['[1,]', 'Line 1: expected a value'],
    ['nul', 'Line 1: expected a value'],
    ['[1] 2', 'Line 1: unexpected text after the value'],
    ['{"a":1,"a":2}', 'Line 1: the key "a" is repeated'],
    ['"a\\x"', 'Line 1: this text is not a valid JSON string'],
    ['01', 'Line 1: this is not a valid JSON number'],
    ['[1.]', 'Line 1: this is not a valid JSON number'],
    ['-', 'Line 1: this is not a valid JSON number'],
  ])('%j says %s', (text, message) => {
    expect(failure(text).message).toBe(message);
  });

  test('an error reads in the reader locale', () => {
    expect(failure('[1] 2').text(translatorFor('pt-BR').t)).toBe('Linha 1: texto inesperado depois do valor');
    expect(failure('[1] 2').text(translatorFor('es').t)).toBe('Línea 1: texto inesperado después del valor');
  });

  test('accepts 500 levels and refuses the next', () => {
    const nested = (depth: number) => '['.repeat(depth) + ']'.repeat(depth);
    expect(compactJson(parseJsonTree(nested(500)))).toBe(nested(500));
    expect(failure(nested(501)).message).toBe('Line 1: nested too deeply');
  });

  test('refuses nesting past 500 levels instead of overflowing', () => {
    expect(() => parseJsonTree('['.repeat(100_000))).toThrow(TreeParseError);
  });
});
