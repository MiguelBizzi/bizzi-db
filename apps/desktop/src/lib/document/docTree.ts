import type { DocValue } from '@db/shared';
import { tEn, type T } from '../../i18n';
import type { TreeSearch } from '../jsonTree/treeSearch';

/**
 * The editable text of a value. Must equal `format_editable` in `crates/mongo/src/values.rs`
 * byte for byte (the shared fixture in `crates/mongo/tests/fixtures/editable.json` checks it),
 * because the editor's original text is sent back as the replace filter.
 */
export function formatEditable(v: DocValue): string {
  return pretty(v, 0, inline);
}

export interface ShellOptions {
  /**
   * Writes `BinData`, `NaN` and `Infinity` instead of their Extended JSON, for text that leaves
   * the app: mongosh reads only these forms. The app reads both.
   */
  forPaste?: boolean;
}

/** `formatEditable`'s layout with shell helpers, the text the nested-value editor shows. */
export function formatShell(v: DocValue, options: ShellOptions = {}): string {
  const leaf = options.forPaste ? inlinePaste : inlineShell;
  return pretty(v, 0, leaf);
}

function indent(depth: number): string {
  return '\n' + '  '.repeat(depth);
}

type Inline = (v: DocValue) => string;

function pretty(v: DocValue, depth: number, leaf: Inline): string {
  if (v.t === 'object' && v.entries.length > 0) {
    const lines = v.entries.map(([k, val]) => indent(depth + 1) + JSON.stringify(k) + ': ' + pretty(val, depth + 1, leaf));
    return '{' + lines.join(',') + indent(depth) + '}';
  }
  if (v.t === 'array' && v.items.length > 0) {
    const lines = v.items.map((item) => indent(depth + 1) + pretty(item, depth + 1, leaf));
    return '[' + lines.join(',') + indent(depth) + ']';
  }
  return leaf(v);
}

const wrapper = (key: string, v: string) => `{"${key}": ${JSON.stringify(v)}}`;

function inline(v: DocValue): string {
  switch (v.t) {
    case 'null':
      return 'null';
    case 'bool':
      return v.v ? 'true' : 'false';
    case 'int32':
      return v.v;
    // A bare integer that fits in 32 bits would read back as Int32.
    case 'int64':
      return wrapper('$numberLong', v.v);
    case 'double':
      return v.v === 'NaN' || v.v === 'Infinity' || v.v === '-Infinity' ? wrapper('$numberDouble', v.v) : v.v;
    case 'decimal128':
      return wrapper('$numberDecimal', v.v);
    case 'string':
      return JSON.stringify(v.v);
    case 'objectId':
      return wrapper('$oid', v.v);
    case 'date':
      return wrapper('$date', v.v);
    case 'binary':
      return `{"$binary": {"base64": ${JSON.stringify(v.base64)}, "subType": "${v.subtype.toString(16).padStart(2, '0')}"}}`;
    case 'timestamp':
      return `{"$timestamp": {"t": ${v.seconds}, "i": ${v.increment}}}`;
    case 'regex':
      return `{"$regularExpression": {"pattern": ${JSON.stringify(v.pattern)}, "options": ${JSON.stringify(v.options)}}}`;
    case 'object':
      return '{' + v.entries.map(([k, val]) => JSON.stringify(k) + ': ' + inline(val)).join(', ') + '}';
    case 'array':
      return '[' + v.items.map(inline).join(', ') + ']';
    case 'minKey':
      return '{"$minKey": 1}';
    case 'maxKey':
      return '{"$maxKey": 1}';
    case 'undefined':
      return '{"$undefined": true}';
    case 'other':
      return v.ejson;
  }
}

function uuidText(base64: string): string | null {
  const hex = Array.from(atob(base64), (c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('');
  if (hex.length !== 32) return null;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * The pattern with the `/`s that would end the literal early escaped. `null` when the closing `/`
 * would not end it: inside an open class, or after a trailing backslash.
 */
function regexBody(pattern: string): string | null {
  let out = '';
  let inClass = false;
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '\\') {
      if (++i === pattern.length) return null;
      out += c + pattern[i];
      continue;
    }
    if (c === '[') inClass = true;
    else if (c === ']') inClass = false;
    out += c === '/' && !inClass ? '\\/' : c;
  }
  return inClass ? null : out;
}

const hasLineBreak = (s: string) => /[\n\r\u2028\u2029]/.test(s);

/** The parser refuses other flags, and drops repeated ones. */
const REGEX_FLAGS = /^i?l?m?s?u?x?$/;

function regexLiteral(pattern: string, options: string, escape: boolean): string | null {
  // `//` and `/*` open a comment.
  if (pattern === '' || pattern.startsWith('*') || hasLineBreak(pattern) || !REGEX_FLAGS.test(options)) return null;
  const body = regexBody(pattern);
  if (body === null || (!escape && body !== pattern)) return null;
  return `/${body}/${options}`;
}

function inlineShellWith(v: DocValue, forPaste: boolean): string {
  const recurse = (child: DocValue) => inlineShellWith(child, forPaste);
  switch (v.t) {
    case 'int64':
      return `NumberLong(${JSON.stringify(v.v)})`;
    case 'decimal128':
      return `NumberDecimal(${JSON.stringify(v.v)})`;
    case 'objectId':
      return `ObjectId(${JSON.stringify(v.v)})`;
    case 'date':
      return `ISODate(${JSON.stringify(v.v)})`;
    case 'timestamp':
      return `Timestamp(${v.seconds}, ${v.increment})`;
    case 'minKey':
      return 'MinKey()';
    case 'maxKey':
      return 'MaxKey()';
    case 'regex':
      return regexLiteral(v.pattern, v.options, forPaste) ?? inline(v);
    case 'binary': {
      const uuid = v.subtype === 4 ? uuidText(v.base64) : null;
      if (uuid) return `UUID("${uuid}")`;
      return forPaste ? `BinData(${v.subtype}, ${JSON.stringify(v.base64)})` : inline(v);
    }
    case 'double':
      return forPaste && (v.v === 'NaN' || v.v === 'Infinity' || v.v === '-Infinity') ? v.v : inline(v);
    case 'object':
      return '{' + v.entries.map(([k, val]) => JSON.stringify(k) + ': ' + recurse(val)).join(', ') + '}';
    case 'array':
      return '[' + v.items.map(recurse).join(', ') + ']';
    default:
      return inline(v);
  }
}

const inlineShell: Inline = (v) => inlineShellWith(v, false);
const inlinePaste: Inline = (v) => inlineShellWith(v, true);

const TYPE_LABELS: Record<Exclude<DocValue['t'], 'other'>, string> = {
  null: 'Null',
  bool: 'Boolean',
  int32: 'Int32',
  int64: 'Int64',
  double: 'Double',
  decimal128: 'Decimal128',
  string: 'String',
  objectId: 'ObjectId',
  date: 'Date',
  binary: 'Binary',
  timestamp: 'Timestamp',
  regex: 'Regex',
  object: 'Object',
  array: 'Array',
  minKey: 'MinKey',
  maxKey: 'MaxKey',
  undefined: 'Undefined',
};

const OTHER_LABELS: Record<string, string> = {
  $code: 'Code',
  $symbol: 'Symbol',
  $dbPointer: 'DBPointer',
  $date: 'Date',
};

export function typeLabel(v: DocValue): string {
  if (v.t !== 'other') return TYPE_LABELS[v.t];
  const key = /^\{\s*"(\$[A-Za-z]+)"/.exec(v.ejson)?.[1];
  return (key && OTHER_LABELS[key]) || 'Other';
}

const ALIAS_LABELS: Record<string, string> = {
  double: 'Double',
  string: 'String',
  object: 'Object',
  array: 'Array',
  binData: 'Binary',
  undefined: 'Undefined',
  objectId: 'ObjectId',
  bool: 'Boolean',
  date: 'Date',
  null: 'Null',
  regex: 'Regex',
  dbPointer: 'DBPointer',
  javascript: 'Code',
  symbol: 'Symbol',
  javascriptWithScope: 'Code',
  int: 'Int32',
  timestamp: 'Timestamp',
  long: 'Int64',
  decimal: 'Decimal128',
  minKey: 'MinKey',
  maxKey: 'MaxKey',
};

/** The `typeLabel` name for a BSON type alias as `documentsSampleFields` reports it. */
export function bsonAliasLabel(alias: string): string {
  return ALIAS_LABELS[alias] ?? alias;
}

function truncate(text: string, max: number): string {
  return text.length > max ? text.slice(0, Math.max(0, max - 1)) + '…' : text;
}

/**
 * `text` with every whitespace run that holds a line break turned into one
 * space, read only as far as `limit + 1` output characters. The result equals
 * the whole collapsed string up to that point.
 */
export function collapsedPrefix(text: string, limit: number): string {
  let out = '';
  let i = 0;
  while (i < text.length && out.length <= limit) {
    if (!/\s/.test(text[i])) {
      out += text[i++];
      continue;
    }
    let j = i;
    let lineBreak = false;
    while (j < text.length && /\s/.test(text[j])) {
      if (text[j] === '\n' || text[j] === '\r') lineBreak = true;
      j++;
    }
    out += lineBreak ? ' ' : text.slice(i, Math.min(j, i + limit + 1));
    i = j;
  }
  return out;
}

function inlineString(text: string, max: number): string {
  return previewText({ t: 'string', v: collapsedPrefix(text, max) }, max);
}

function inlineItem(v: DocValue): string {
  if (v.t === 'object') return v.entries.length === 0 ? '{}' : '{…}';
  if (v.t === 'array') return v.items.length === 0 ? '[]' : '[…]';
  return v.t === 'string' ? inlineString(v.v, 40) : previewText(v, 40);
}

function inlineList(open: string, close: string, count: number, part: (i: number) => string, pad: string, max: number): string {
  const wrap = (shown: string[], more: boolean) =>
    `${open}${pad}${[...shown, ...(more ? ['…'] : [])].join(', ')}${pad}${close}`;
  // Every part is at least one character, so `max` parts always overfill the preview.
  const parts = Array.from({ length: Math.min(count, max) }, (_, i) => part(i));
  let fit = 0;
  while (fit < parts.length && wrap(parts.slice(0, fit + 1), fit + 1 < count).length <= max) fit++;
  return truncate(wrap(parts.slice(0, fit), fit < count), max);
}

/** One-line grid text: the first fields or items of a container, nested containers collapsed. */
export function inlinePreview(v: DocValue, max = 60): string {
  if (v.t === 'object') {
    if (v.entries.length === 0) return '{}';
    return inlineList('{', '}', v.entries.length, (i) => `${truncate(v.entries[i][0], max)}: ${inlineItem(v.entries[i][1])}`, ' ', max);
  }
  if (v.t === 'array') {
    if (v.items.length === 0) return '[]';
    return inlineList('[', ']', v.items.length, (i) => inlineItem(v.items[i]), '', max);
  }
  return v.t === 'string' ? inlineString(v.v, max) : previewText(v, max);
}

export function previewText(v: DocValue, max = 80, t: T = tEn): string {
  switch (v.t) {
    case 'object':
      return v.entries.length === 0 ? '{}' : `{ ${t('document.tree.fields', { count: v.entries.length, amount: String(v.entries.length) })} }`;
    case 'array':
      return v.items.length === 0 ? '[]' : `[ ${t('document.tree.items', { count: v.items.length, amount: String(v.items.length) })} ]`;
    case 'string':
      return truncate(JSON.stringify(v.v), max);
    case 'objectId':
      return `ObjectId('${v.v}')`;
    case 'int32':
    case 'int64':
    case 'double':
    case 'decimal128':
    case 'date':
      return v.v;
    case 'binary':
      return truncate(`Binary(${v.subtype}, '${v.base64}')`, max);
    case 'timestamp':
      return `Timestamp(${v.seconds}, ${v.increment})`;
    case 'regex':
      return truncate(`/${v.pattern}/${v.options}`, max);
    case 'other':
      return truncate(v.ejson, max);
    default:
      return inline(v);
  }
}

export type TreePath = (string | number)[];

export interface TreeRow {
  docIndex: number;
  /** Relative to the document; `[]` is the document itself. */
  path: TreePath;
  /** Where the row is among all siblings, shown or not. Unlike `path`, it survives a rename. */
  position: string;
  depth: number;
  key: string;
  value: DocValue;
  expandable: boolean;
  expanded: boolean;
}

export function treeKey(docIndex: number, path: TreePath): string {
  return JSON.stringify([docIndex, ...path]);
}

function isExpandable(v: DocValue): boolean {
  return (v.t === 'object' && v.entries.length > 0) || (v.t === 'array' && v.items.length > 0);
}

export interface FlattenOptions {
  rootLabel?: string;
  search?: TreeSearch | null;
}

/**
 * The visible rows of a page of documents. A key in `toggled` flips its node from the default:
 * documents start open, nested values start closed. A search opens the ancestors of its matches
 * and hides the rest, except below a match that leads to no other match.
 */
export function flattenTree(
  docs: DocValue[],
  toggled: ReadonlySet<string>,
  t: T = tEn,
  { rootLabel, search }: FlattenOptions = {},
): TreeRow[] {
  const rows: TreeRow[] = [];
  const visit = (docIndex: number, path: TreePath, position: string, key: string, value: DocValue, showAll: boolean) => {
    const depth = path.length;
    const id = treeKey(docIndex, path);
    const expandable = isExpandable(value);
    const ancestor = search?.ancestors.has(id) ?? false;
    const open = expandable && (depth === 0 || ancestor) !== toggled.has(id);
    rows.push({ docIndex, path, position, depth, key, value, expandable, expanded: open });
    if (!open) return;
    const unfiltered = showAll || (!ancestor && (search?.matches.has(id) ?? false));
    const child = (segment: string | number, item: DocValue, index: number) => {
      const childPath = [...path, segment];
      if (!unfiltered) {
        const childId = treeKey(docIndex, childPath);
        if (!search?.matches.has(childId) && !search?.ancestors.has(childId)) return;
      }
      visit(docIndex, childPath, `${position}.${index}`, String(segment), item, unfiltered);
    };
    if (value.t === 'object') {
      value.entries.forEach(([k, item], i) => child(k, item, i));
    } else if (value.t === 'array') {
      value.items.forEach((item, i) => child(i, item, i));
    }
  };
  docs.forEach((doc, i) => {
    const id = documentId(doc);
    const label = rootLabel ?? (id ? previewText(id, 60) : t('document.tree.documentNumber', { number: String(i + 1) }));
    visit(i, [], String(i), label, doc, !search);
  });
  return rows;
}

export function documentId(doc: DocValue): DocValue | undefined {
  if (doc.t !== 'object') return undefined;
  return doc.entries.find(([k]) => k === '_id')?.[1];
}
