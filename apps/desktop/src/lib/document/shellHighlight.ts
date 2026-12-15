import { SHELL_METHOD_NAMES } from './shellComplete';

export type ShellMarkClass = 'keyword' | 'function' | 'type';

export interface ShellMark {
  from: number;
  to: number;
  cls: ShellMarkClass;
}

const HELPERS = new Set([
  'ObjectId',
  'ISODate',
  'NumberLong',
  'NumberInt',
  'NumberDecimal',
  'UUID',
  'BinData',
  'Timestamp',
  'MinKey',
  'MaxKey',
]);
const CURSOR_ONLY = new Set(['toArray', 'pretty', 'count', 'explain', 'hint', 'batchSize', 'forEach', 'map']);

const IDENT_START = /[A-Za-z_$]/;
const IDENT_PART = /[\w$]/;

function nextSignificant(text: string, from: number): string | undefined {
  let i = from;
  while (i < text.length && /\s/.test(text[i])) i++;
  return text[i];
}

function prevSignificant(text: string, from: number): string | undefined {
  let i = from - 1;
  while (i >= 0 && /\s/.test(text[i])) i--;
  return text[i];
}

/**
 * Shell words the JavaScript grammar cannot tell apart from ordinary identifiers: `$` operator keys,
 * the `db` global, collection and cursor methods, and the BSON constructors the shell accepts.
 */
export function shellTokenMarks(text: string): ShellMark[] {
  const marks: ShellMark[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '/' && text[i + 1] === '/') {
      const end = text.indexOf('\n', i);
      i = end < 0 ? text.length : end;
      continue;
    }
    if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 2;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      i++;
      while (i < text.length && text[i] !== c) {
        if (text[i] === '\\') i++;
        // An unterminated '…' or "…" string ends at the newline, as in the Rust splitter.
        else if (text[i] === '\n' && c !== '`') break;
        i++;
      }
      i++;
      continue;
    }
    if (!IDENT_START.test(c) || (i > 0 && IDENT_PART.test(text[i - 1]))) {
      i++;
      continue;
    }
    let end = i + 1;
    while (end < text.length && IDENT_PART.test(text[end])) end++;
    const word = text.slice(i, end);
    const before = prevSignificant(text, i);
    const after = nextSignificant(text, end);
    let cls: ShellMarkClass | null = null;
    if (word.startsWith('$')) {
      if (after === ':' && (before === '{' || before === ',')) cls = 'keyword';
    } else if (before === '.') {
      if (after === '(' && (SHELL_METHOD_NAMES.has(word) || CURSOR_ONLY.has(word))) cls = 'function';
    } else if (word === 'db' && after !== ':') {
      cls = 'keyword';
    } else if (HELPERS.has(word)) {
      cls = 'type';
    }
    if (cls) marks.push({ from: i, to: end, cls });
    i = end;
  }
  return marks;
}
