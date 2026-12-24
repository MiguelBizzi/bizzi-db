import type { DocValue } from '@db/shared';
import { formatEditable } from '../document/docTree';
import type { DesktopMessages } from '../../locales';
import { MessageError } from '../messageError';

type ParseErrorName = keyof DesktopMessages['table']['json']['errors'];

export class TreeParseError extends MessageError {
  constructor(
    key: MessageError['key'],
    params: MessageError['params'] = {},
    /** 1-based. */
    readonly line?: number,
  ) {
    super(key, params);
    this.name = 'TreeParseError';
  }
}

const MAX_DEPTH = 500;
const WHITESPACE = /[ \t\n\r]*/y;
// Unrolled: `(?:char|escape)*` can exhaust the regex stack on a long string.
const STRING = /"[^"\\\u0000-\u001f]*(?:\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4})[^"\\\u0000-\u001f]*)*"/y;
const NUMBER = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
const NUMBER_TAIL = /[\d.eE+-]/;
const LITERALS: [string, DocValue][] = [
  ['true', { t: 'bool', v: true }],
  ['false', { t: 'bool', v: false }],
  ['null', { t: 'null' }],
];

export function isJsonNumber(text: string): boolean {
  NUMBER.lastIndex = 0;
  return NUMBER.exec(text)?.[0] === text;
}

export function parseJsonTree(text: string): DocValue {
  let at = 0;

  const fail = (name: ParseErrorName, params: MessageError['params'] = {}, where = at): never => {
    const line = text.slice(0, where).split('\n').length;
    const key = where >= text.length ? 'unexpectedEnd' : name;
    throw new TreeParseError(`table.json.errors.${key}`, { ...params, line }, line);
  };

  const match = (pattern: RegExp): string | undefined => {
    pattern.lastIndex = at;
    const found = pattern.exec(text)?.[0];
    if (found !== undefined) at = pattern.lastIndex;
    return found;
  };

  const eat = (char: string): boolean => {
    match(WHITESPACE);
    if (text[at] !== char) return false;
    at++;
    return true;
  };

  const separator = (close: string): boolean => {
    if (eat(close)) return false;
    if (eat(',')) return true;
    return fail('expected', { expected: text[at] === '}' || text[at] === ']' ? close : ',' });
  };

  const string = (): string => JSON.parse(match(STRING) ?? fail('badString'));

  const value = (depth: number): DocValue => {
    match(WHITESPACE);
    const char = text[at];
    if (char === '{' || char === '[') {
      if (depth >= MAX_DEPTH) fail('tooDeep');
      at++;
      return char === '{' ? object(depth + 1) : array(depth + 1);
    }
    if (char === '"') return { t: 'string', v: string() };
    if (char === '-' || (char >= '0' && char <= '9')) {
      const start = at;
      const number = match(NUMBER);
      if (number === undefined || NUMBER_TAIL.test(text.charAt(at))) return fail('badNumber', {}, start);
      return { t: 'double', v: number };
    }
    for (const [word, literal] of LITERALS) {
      if (text.startsWith(word, at)) {
        at += word.length;
        return literal;
      }
    }
    return fail('expectedValue');
  };

  const object = (depth: number): DocValue => {
    const entries: [string, DocValue][] = [];
    const keys = new Set<string>();
    if (eat('}')) return { t: 'object', entries };
    do {
      match(WHITESPACE);
      if (text[at] !== '"') fail('expected', { expected: '"' });
      const start = at;
      const key = string();
      if (keys.has(key)) fail('duplicateKey', { key: JSON.stringify(key) }, start);
      keys.add(key);
      if (!eat(':')) fail('expected', { expected: ':' });
      entries.push([key, value(depth)]);
    } while (separator('}'));
    return { t: 'object', entries };
  };

  const array = (depth: number): DocValue => {
    const items: DocValue[] = [];
    if (eat(']')) return { t: 'array', items };
    do {
      items.push(value(depth));
    } while (separator(']'));
    return { t: 'array', items };
  };

  const tree = value(0);
  match(WHITESPACE);
  if (at < text.length) fail('extraText');
  return tree;
}

export function compactJson(tree: DocValue): string {
  switch (tree.t) {
    case 'object':
      return '{' + tree.entries.map(([k, v]) => JSON.stringify(k) + ':' + compactJson(v)).join(',') + '}';
    case 'array':
      return '[' + tree.items.map(compactJson).join(',') + ']';
    default:
      return formatEditable(tree);
  }
}
