import type { FieldSample } from '@db/shared';
import type { MessageKey } from '@db/i18n';
import type { DesktopMessages } from '../../locales';
import { tEn, type T } from '../../i18n';

export type ShellCompletionType = 'collection' | 'method' | 'operator' | 'field' | 'keyword';

export interface ShellCompletion {
  label: string;
  type: ShellCompletionType;
  /** Text to insert when it differs from `label` (a field path that needs quotes, a snippet). */
  apply?: string;
  /** Where the caret goes inside `apply`; absent puts it after the inserted text. */
  caret?: number;
  detail?: string;
  boost?: number;
}

export interface ShellField {
  path: string;
  /** BSON type names, most common first. */
  types: string[];
}

export interface ShellCompletionContext {
  collections: string[];
  fields: ShellField[];
}

export function sampleShellFields(sample: FieldSample): ShellField[] {
  return sample.fields.map(({ path, types }) => ({
    path,
    types: [...types].sort((a, b) => b[1] - a[1]).map(([name]) => name),
  }));
}

// What `parse_command` in crates/mongo accepts, with the arguments it reads.
const METHODS: Record<string, string> = {
  find: 'find(filter, projection)',
  findOne: 'findOne(filter, projection)',
  aggregate: 'aggregate(pipeline)',
  countDocuments: 'countDocuments(filter)',
  estimatedDocumentCount: 'estimatedDocumentCount()',
  distinct: 'distinct(field, filter)',
  insertOne: 'insertOne(document)',
  insertMany: 'insertMany(documents)',
  updateOne: 'updateOne(filter, update)',
  updateMany: 'updateMany(filter, update)',
  replaceOne: 'replaceOne(filter, replacement)',
  deleteOne: 'deleteOne(filter)',
  deleteMany: 'deleteMany(filter)',
  createIndex: 'createIndex(keys, options)',
  dropIndex: 'dropIndex(name)',
  getIndexes: 'getIndexes()',
  drop: 'drop()',
};
const CURSOR_CHAIN: Record<string, string> = {
  sort: 'sort(spec)',
  limit: 'limit(n)',
  skip: 'skip(n)',
  project: 'project(projection)',
  projection: 'projection(projection)',
};
const DB_HELPERS: Record<string, string> = {
  getCollection: 'getCollection(name)',
  runCommand: 'runCommand(command)',
  adminCommand: 'adminCommand(command)',
  getCollectionNames: 'getCollectionNames()',
};
/** Every method name the shell grammar calls, for highlighting. */
export const SHELL_METHOD_NAMES: ReadonlySet<string> = new Set([
  ...Object.keys(METHODS),
  ...Object.keys(CURSOR_CHAIN),
  ...Object.keys(DB_HELPERS),
]);

const KEYWORDS = ['db', 'use', 'show dbs', 'show collections'];
const SHOW_TARGETS = ['dbs', 'databases', 'collections'];

const SNIPPETS: { text: string; caret: number }[] = [
  { text: 'find({})', caret: 'find({'.length },
  { text: 'aggregate([])', caret: 'aggregate(['.length },
  { text: 'updateOne({}, { $set: {} })', caret: 'updateOne({'.length },
  { text: 'insertOne({})', caret: 'insertOne({'.length },
  { text: 'countDocuments({})', caret: 'countDocuments({'.length },
];

type Described = MessageKey<DesktopMessages>;

const QUERY_OPERATORS: Record<string, Described> = {
  $eq: 'document.complete.query.eq',
  $ne: 'document.complete.query.ne',
  $gt: 'document.complete.query.gt',
  $gte: 'document.complete.query.gte',
  $lt: 'document.complete.query.lt',
  $lte: 'document.complete.query.lte',
  $in: 'document.complete.query.in',
  $nin: 'document.complete.query.nin',
  $exists: 'document.complete.query.exists',
  $type: 'document.complete.query.type',
  $regex: 'document.complete.query.regex',
  $and: 'document.complete.query.and',
  $or: 'document.complete.query.or',
  $nor: 'document.complete.query.nor',
  $not: 'document.complete.query.not',
  $elemMatch: 'document.complete.query.elemMatch',
  $size: 'document.complete.query.size',
  $all: 'document.complete.query.all',
};
const UPDATE_OPERATORS: Record<string, Described> = {
  $set: 'document.complete.update.set',
  $unset: 'document.complete.update.unset',
  $inc: 'document.complete.update.inc',
  $push: 'document.complete.update.push',
  $pull: 'document.complete.update.pull',
  $addToSet: 'document.complete.update.addToSet',
  $rename: 'document.complete.update.rename',
};
const ACCUMULATORS: Record<string, Described> = {
  $sum: 'document.complete.accumulator.sum',
  $avg: 'document.complete.accumulator.avg',
  $min: 'document.complete.accumulator.min',
  $max: 'document.complete.accumulator.max',
  $first: 'document.complete.accumulator.first',
  $last: 'document.complete.accumulator.last',
};
const STAGES: Record<string, Described> = {
  $match: 'document.complete.stage.match',
  $project: 'document.complete.stage.project',
  $group: 'document.complete.stage.group',
  $sort: 'document.complete.stage.sort',
  $limit: 'document.complete.stage.limit',
  $skip: 'document.complete.stage.skip',
  $unwind: 'document.complete.stage.unwind',
  $lookup: 'document.complete.stage.lookup',
  $addFields: 'document.complete.stage.addFields',
  $count: 'document.complete.stage.count',
  $facet: 'document.complete.stage.facet',
};

const BOOST = { field: 10, collection: 5, method: 4, operator: 3, snippet: 2, keyword: 0 };

const IDENT = /^[A-Za-z_$][\w$]*$/;
const COLLECTION_NAME = /^[A-Za-z_$][\w$]*(\.[\w$]+)*$/;
const COLLECTION_REF = String.raw`db(?:\[\s*(['"])(.*?)\1\s*\]|\.getCollection\(\s*(['"])(.*?)\3\s*\))`;
const BRACKET_METHOD = new RegExp(String.raw`^${COLLECTION_REF}\.(\w*)$`, 's');
const FIND_CALL = new RegExp(
  String.raw`^(?:${COLLECTION_REF}|db\.[\w$.]+?)\.find\s*\(`,
  's',
);

interface Scan {
  stack: { ch: string; at: number }[];
  inString: boolean;
  inComment: boolean;
  /** Where the statement the end of the text belongs to begins. */
  stmtStart: number;
}

const CLOSERS: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

// A newline ends a statement unless it sits inside brackets or the next line continues the chain
// with a leading `.`, the same rule as `split_ranges` in crates/mongo.
function scan(text: string): Scan {
  const stack: Scan['stack'] = [];
  let quote: string | null = null;
  let lineComment = false;
  let blockComment = false;
  let stmtStart = 0;
  let lastSig: string | null = null;
  let pendingNew = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (lineComment) {
      if (c !== '\n') continue;
      lineComment = false;
    } else if (blockComment) {
      if (c === '*' && text[i + 1] === '/') {
        blockComment = false;
        i++;
      }
      continue;
    } else if (quote) {
      if (c === '\\') {
        i++;
        continue;
      }
      if (c === quote) {
        quote = null;
        continue;
      }
      // A newline ends an unterminated '…' or "…" string, as in the Rust splitter.
      if (c !== '\n' || quote === '`') continue;
      quote = null;
    }
    if (c === '\n') {
      if (stack.length === 0) pendingNew = lastSig !== null && lastSig !== '.';
      continue;
    }
    if (/\s/.test(c)) continue;
    if (c === '/' && text[i + 1] === '/') {
      lineComment = true;
      continue;
    }
    if (c === '/' && text[i + 1] === '*') {
      blockComment = true;
      i++;
      continue;
    }
    if (pendingNew && stack.length === 0 && c !== '.') stmtStart = i;
    pendingNew = false;
    lastSig = c;
    if (c === "'" || c === '"' || c === '`') quote = c;
    else if (c === '(' || c === '[' || c === '{') stack.push({ ch: c, at: i });
    else if (CLOSERS[c]) {
      if (stack[stack.length - 1]?.ch === CLOSERS[c]) stack.pop();
    } else if (c === ';' && stack.length === 0) stmtStart = i + 1;
  }
  return { stack, inString: quote !== null, inComment: lineComment || blockComment, stmtStart };
}

/** 0 when the word starts the label, 1 when it starts a later dotted or underscored part, -1 otherwise. */
function matchTier(label: string, word: string): number {
  if (!word) return 0;
  const text = label.toLowerCase();
  const needle = word.toLowerCase();
  if (text.startsWith(needle)) return 0;
  if (text.includes(`.${needle}`) || text.includes(`_${needle}`)) return 1;
  return -1;
}

function entries(table: Record<string, string>, type: ShellCompletionType, boost: number): ShellCompletion[] {
  return Object.entries(table).map(([label, detail]) => ({ label, type, detail, boost }));
}

function described(table: Record<string, Described>, type: ShellCompletionType, boost: number, t: T): ShellCompletion[] {
  return Object.entries(table).map(([label, key]) => ({ label, type, detail: t(key), boost }));
}

function plain(labels: string[], type: ShellCompletionType, detail?: string): ShellCompletion[] {
  return labels.map((label) => ({ label, type, detail, boost: BOOST[type] }));
}

// Same order as `finish()` in sqlComplete: boost first, then how well the word matches; a label the
// user already typed in full is not worth a popup.
function result(caret: number, word: string, candidates: ShellCompletion[]) {
  const typed = word.toLowerCase();
  const ranked = candidates
    .map((option) => ({ option, tier: matchTier(option.label, word) }))
    .filter(({ option, tier }) => tier >= 0 && option.label.toLowerCase() !== typed)
    .sort((a, b) => (b.option.boost ?? 0) - (a.option.boost ?? 0) || a.tier - b.tier);
  return ranked.length === 0 ? null : { from: caret - word.length, options: ranked.map(({ option }) => option) };
}

function methodCompletions(caret: number, word: string, t: T) {
  const snippets = SNIPPETS.map(
    ({ text, caret: at }): ShellCompletion => ({
      label: text,
      type: 'keyword',
      apply: text,
      caret: at,
      detail: t('document.complete.snippet'),
      boost: BOOST.snippet,
    }),
  );
  return result(caret, word, [...entries(METHODS, 'method', BOOST.method), ...snippets]);
}

function fieldOptions(fields: ShellField[]): ShellCompletion[] {
  return fields.map(({ path, types }) => ({
    label: path,
    type: 'field',
    detail: types.join(' | '),
    boost: BOOST.field,
    ...(IDENT.test(path) ? {} : { apply: JSON.stringify(path) }),
  }));
}

type KeyMode = 'shell' | 'filter';

function keyCompletions(before: string, caret: number, scanned: Scan, fields: ShellField[], mode: KeyMode, t: T) {
  const word = /[$\w.]*$/.exec(before)![0];
  const prior = before.slice(0, before.length - word.length).trimEnd();
  if (!prior.endsWith('{') && !prior.endsWith(',')) return null;

  const { stack } = scanned;
  const n = stack.length;
  const stage =
    mode === 'shell' &&
    n >= 3 &&
    stack[n - 2].ch === '[' &&
    stack[n - 3].ch === '(' &&
    before.slice(0, stack[n - 3].at).trimEnd().endsWith('.aggregate');
  if (stage && (word === '' || word.startsWith('$'))) {
    return result(caret, word, described(STAGES, 'operator', BOOST.operator, t));
  }

  if (word.startsWith('$')) {
    const pipeline = mode === 'shell' && /\.aggregate\s*\(/.test(before.slice(scanned.stmtStart));
    const operators = {
      ...QUERY_OPERATORS,
      ...(mode === 'shell' ? UPDATE_OPERATORS : {}),
      ...(pipeline ? ACCUMULATORS : {}),
    };
    return result(caret, word, described(operators, 'operator', BOOST.operator, t));
  }
  return result(caret, word, fieldOptions(fields));
}

function collectionCompletions(prefix: string, caret: number, ctx: ShellCompletionContext, t: T) {
  const names = ctx.collections.filter((name) => COLLECTION_NAME.test(name));
  return result(caret, prefix, [
    ...plain(names, 'collection', t('document.complete.collection')),
    ...entries(DB_HELPERS, 'method', BOOST.method),
  ]);
}

export function shellCompletions(
  text: string,
  caret: number,
  ctx: ShellCompletionContext,
  t: T = tEn,
): { from: number; options: ShellCompletion[] } | null {
  const before = text.slice(0, caret);
  const scanned = scan(before);
  if (scanned.inString || scanned.inComment) return null;

  const { stack } = scanned;
  if (stack.length > 0) {
    return stack[stack.length - 1].ch === '{' ? keyCompletions(before, caret, scanned, ctx.fields, 'shell', t) : null;
  }

  const stmt = before.slice(scanned.stmtStart).trimStart();

  const chain = /\)\s*\.(\w*)$/.exec(stmt);
  if (chain && FIND_CALL.test(stmt)) {
    return result(caret, chain[1], entries(CURSOR_CHAIN, 'method', BOOST.method));
  }

  const bracket = BRACKET_METHOD.exec(stmt);
  if (bracket) return methodCompletions(caret, bracket[5], t);

  const dbDot = /^db\.([\w$.]*)$/.exec(stmt);
  if (dbDot) {
    const path = dbDot[1];
    const dot = path.lastIndexOf('.');
    if (dot < 0) return collectionCompletions(path, caret, ctx, t);
    const collection = path.slice(0, dot);
    const method = path.slice(dot + 1);
    const methods = () => methodCompletions(caret, method, t);
    if (ctx.collections.includes(collection)) return methods();
    if (ctx.collections.some((name) => name.startsWith(path))) return collectionCompletions(path, caret, ctx, t);
    return collection.includes('.') ? null : methods();
  }

  const show = /^show\s+(\w*)$/.exec(stmt);
  if (show) return result(caret, show[1], plain(SHOW_TARGETS, 'keyword'));

  const word = /^\w*$/.exec(stmt);
  if (word) return result(caret, word[0], plain(KEYWORDS, 'keyword'));
  return null;
}

/** Field and query-operator keys for a filter document such as `{ age: { $gt: 30 } }`. */
export function filterCompletions(
  text: string,
  caret: number,
  fields: ShellField[],
  t: T = tEn,
): { from: number; options: ShellCompletion[] } | null {
  const before = text.slice(0, caret);
  const scanned = scan(before);
  if (scanned.inString || scanned.inComment) return null;
  const top = scanned.stack[scanned.stack.length - 1];
  return top?.ch === '{' ? keyCompletions(before, caret, scanned, fields, 'filter', t) : null;
}

const METHOD_ALTERNATION = Object.keys(METHODS).join('|');

/** The collection the statement at `caret` is working on, for sampling its fields. */
export function shellCollectionAt(text: string, caret: number): string | null {
  const before = text.slice(0, caret);
  const stmt = before.slice(scan(before).stmtStart).trimStart();
  const quoted = new RegExp(String.raw`^${COLLECTION_REF}\.(?:${METHOD_ALTERNATION})\b`, 's').exec(stmt);
  if (quoted) return quoted[2] ?? quoted[4];
  const dotted = new RegExp(String.raw`^db\.([\w$.]+?)\.(?:${METHOD_ALTERNATION})\b\s*\(`).exec(stmt);
  return dotted ? dotted[1] : null;
}
