import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { DocValue } from '@db/shared';
import { tEn, translatorFor } from '../../i18n';
import { parseJsonTree } from '../jsonTree/parseJson';
import { searchTree } from '../jsonTree/treeSearch';
import { bsonAliasLabel, documentId, flattenTree, formatEditable, formatShell, inlinePreview, previewText, treeKey, typeLabel } from './docTree';

interface FixtureEntry {
  name: string;
  value: DocValue;
  text: string;
}

const fixture: FixtureEntry[] = JSON.parse(
  readFileSync(
    path.resolve(import.meta.dir, '../../../../../crates/mongo/tests/fixtures/editable.json'),
    'utf8',
  ),
);

interface ShellFixtureEntry {
  name: string;
  value: DocValue;
  editor: string;
  paste: string;
}

// Rust parses both forms of every entry back to `value` (values.rs `shell_fixture_parses_back`).
const shellFixture: ShellFixtureEntry[] = JSON.parse(
  readFileSync(path.resolve(import.meta.dir, '../../../../../crates/mongo/tests/fixtures/shell.json'), 'utf8'),
);

const int32 = (v: number): DocValue => ({ t: 'int32', v: String(v) });
const str = (v: string): DocValue => ({ t: 'string', v });
const obj = (...entries: [string, DocValue][]): DocValue => ({ t: 'object', entries });
const arr = (...items: DocValue[]): DocValue => ({ t: 'array', items });
const oid: DocValue = { t: 'objectId', v: '507f1f77bcf86cd799439011' };

describe('formatEditable', () => {
  test('matches the Rust fixture', () => {
    expect(fixture.length).toBeGreaterThan(40);
    const mismatches = fixture
      .filter((entry) => formatEditable(entry.value) !== entry.text)
      .map((entry) => entry.name);
    expect(mismatches).toEqual([]);
  });

  test('keeps entry order', () => {
    expect(formatEditable(obj(['10', int32(1)], ['2', int32(2)]))).toBe('{\n  "10": 1,\n  "2": 2\n}');
  });
});

describe('formatShell', () => {
  test('matches the Rust shell fixture in both forms', () => {
    expect(shellFixture.length).toBeGreaterThan(40);
    const mismatches = shellFixture
      .filter((entry) => formatShell(entry.value) !== entry.editor || formatShell(entry.value, { forPaste: true }) !== entry.paste)
      .map((entry) => entry.name);
    expect(mismatches).toEqual([]);
  });
});

describe('typeLabel', () => {
  test('names BSON types', () => {
    expect(typeLabel(str('a'))).toBe('String');
    expect(typeLabel(int32(1))).toBe('Int32');
    expect(typeLabel({ t: 'int64', v: '1' })).toBe('Int64');
    expect(typeLabel({ t: 'double', v: '1.5' })).toBe('Double');
    expect(typeLabel({ t: 'decimal128', v: '1.10' })).toBe('Decimal128');
    expect(typeLabel(oid)).toBe('ObjectId');
    expect(typeLabel({ t: 'date', v: '2024-01-02T03:04:05.006Z' })).toBe('Date');
    expect(typeLabel({ t: 'binary', subtype: 0, base64: '' })).toBe('Binary');
    expect(typeLabel({ t: 'timestamp', seconds: 1, increment: 2 })).toBe('Timestamp');
    expect(typeLabel({ t: 'regex', pattern: 'a', options: '' })).toBe('Regex');
    expect(typeLabel(obj())).toBe('Object');
    expect(typeLabel(arr())).toBe('Array');
    expect(typeLabel({ t: 'null' })).toBe('Null');
    expect(typeLabel({ t: 'bool', v: true })).toBe('Boolean');
  });

  test('reads the wrapper of an EJSON fallback', () => {
    expect(typeLabel({ t: 'other', ejson: '{"$code": "x"}' })).toBe('Code');
    expect(typeLabel({ t: 'other', ejson: '{"$symbol": "s"}' })).toBe('Symbol');
    expect(typeLabel({ t: 'other', ejson: '{"$date": {"$numberLong": "1"}}' })).toBe('Date');
  });
});

describe('bsonAliasLabel', () => {
  test('maps the sampler aliases to the tree labels', () => {
    expect(bsonAliasLabel('int')).toBe('Int32');
    expect(bsonAliasLabel('long')).toBe('Int64');
    expect(bsonAliasLabel('decimal')).toBe('Decimal128');
    expect(bsonAliasLabel('binData')).toBe('Binary');
    expect(bsonAliasLabel('javascriptWithScope')).toBe('Code');
    expect(bsonAliasLabel('somethingNew')).toBe('somethingNew');
  });
});

describe('previewText', () => {
  test('summarises containers', () => {
    expect(previewText(obj(['a', int32(1)], ['b', int32(2)], ['c', int32(3)]))).toBe('{ 3 fields }');
    expect(previewText(obj(['a', int32(1)]))).toBe('{ 1 field }');
    expect(previewText(arr(int32(1), int32(2), int32(3), int32(4), int32(5)))).toBe('[ 5 items ]');
    expect(previewText(arr(int32(1)))).toBe('[ 1 item ]');
    expect(previewText(obj())).toBe('{}');
    expect(previewText(arr())).toBe('[]');
  });

  test('shows scalars the way the shell does', () => {
    expect(previewText(oid)).toBe("ObjectId('507f1f77bcf86cd799439011')");
    expect(previewText({ t: 'date', v: '2024-01-02T03:04:05.006Z' })).toBe('2024-01-02T03:04:05.006Z');
    expect(previewText(str('hi'))).toBe('"hi"');
    expect(previewText({ t: 'int64', v: '9007199254740993' })).toBe('9007199254740993');
    expect(previewText({ t: 'null' })).toBe('null');
  });

  test('truncates long strings with an ellipsis', () => {
    const text = previewText(str('x'.repeat(200)), 20);
    expect(text).toBe(`"${'x'.repeat(18)}…`);
    expect(text.length).toBe(20);
  });

  test('keeps string previews on one line', () => {
    expect(previewText(str('a\nb'))).toBe('"a\\nb"');
  });
});

describe('flattenTree', () => {
  const docs = [
    obj(['_id', oid], ['address', obj(['city', str('Lisbon')])], ['tags', arr(str('a'), str('b'))]),
    obj(['_id', int32(2)]),
  ];

  test('opens documents and leaves nested values closed', () => {
    const rows = flattenTree(docs, new Set());
    expect(rows.map((r) => [r.docIndex, r.depth, r.key, r.expanded])).toEqual([
      [0, 0, "ObjectId('507f1f77bcf86cd799439011')", true],
      [0, 1, '_id', false],
      [0, 1, 'address', false],
      [0, 1, 'tags', false],
      [1, 0, '2', true],
      [1, 1, '_id', false],
    ]);
    expect(rows[2].expandable).toBe(true);
    expect(rows[1].expandable).toBe(false);
    expect(rows[2].path).toEqual(['address']);
  });

  test('opens nested values in the expanded set', () => {
    const rows = flattenTree(docs, new Set([treeKey(0, ['tags'])]));
    const tags = rows.filter((r) => r.docIndex === 0 && r.depth === 2);
    expect(tags.map((r) => [r.key, r.path])).toEqual([
      ['0', ['tags', 0]],
      ['1', ['tags', 1]],
    ]);
    expect(rows.find((r) => r.key === 'tags')?.expanded).toBe(true);
  });

  test('a document key in the set closes that document', () => {
    const rows = flattenTree(docs, new Set([treeKey(1, [])]));
    expect(rows.filter((r) => r.docIndex === 1).map((r) => r.depth)).toEqual([0]);
    expect(rows[rows.length - 1].expanded).toBe(false);
  });

  test('a position names a row by where it is, so renaming a parent does not change it', () => {
    const open = (key: string) =>
      flattenTree([obj(['_id', oid], [key, arr(obj(['x', str('a')]), str('b'))])], new Set([treeKey(0, [key]), treeKey(0, [key, 0])]));
    const positions = open('tags').map((r) => r.position);
    expect(positions).toEqual(['0', '0.0', '0.1', '0.1.0', '0.1.0.0', '0.1.1']);
    expect(open('labels').map((r) => r.position)).toEqual(positions);
  });

  test('keys are JSON of the document index and path', () => {
    expect(treeKey(3, ['a', 0])).toBe(JSON.stringify([3, 'a', 0]));
  });
});

describe('flattenTree with a search', () => {
  const root = parseJsonTree('{"user":{"name":"Ada","address":{"city":"Recife","zip":null}},"tags":["a","City"],"n":10}');
  const at = (...path: (string | number)[]) => treeKey(0, path);
  const keys = (query: string, toggled: string[] = []) =>
    flattenTree([root], new Set(toggled), tEn, { search: searchTree(root, query) })
      .map((row) => row.key)
      .slice(1);

  test('shows matches with their ancestors open', () => {
    const rows = flattenTree([root], new Set(), tEn, { rootLabel: 'meta', search: searchTree(root, 'recife') });
    expect(rows.map((row) => row.key)).toEqual(['meta', 'user', 'address', 'city']);
    expect(rows.map((row) => row.expanded)).toEqual([true, true, true, false]);
  });

  test('a matched container opens to all of its children', () => {
    expect(keys('user')).toEqual(['user']);
    expect(keys('user', [at('user')])).toEqual(['user', 'name', 'address']);
    expect(keys('user', [at('user'), at('user', 'address')])).toEqual(['user', 'name', 'address', 'city', 'zip']);
  });

  test('a match that is also an ancestor shows only what matched below it', () => {
    const tree = parseJsonTree('{"ab":{"abc":1,"z":2}}');
    const rows = flattenTree([tree], new Set(), tEn, { search: searchTree(tree, 'ab') });
    expect(rows.map((row) => row.key).slice(1)).toEqual(['ab', 'abc']);
  });

  test('a position counts the siblings a search hides', () => {
    const rows = flattenTree([root], new Set(), tEn, { search: searchTree(root, 'recife') });
    expect(rows.map((row) => row.position)).toEqual(['0', '0.0', '0.0.1', '0.0.1.0']);
  });

  test('an ancestor can be closed', () => {
    expect(keys('recife', [at('user')])).toEqual(['user']);
  });

  test('no matches leaves only the root', () => {
    expect(keys('nothing here')).toEqual([]);
  });

  test('a root label replaces the document name without a search', () => {
    expect(flattenTree([root], new Set(), tEn, { rootLabel: 'meta' })[0]?.key).toBe('meta');
    expect(flattenTree([root], new Set(), tEn, { search: null })).toEqual(flattenTree([root], new Set()));
  });
});

describe('documentId', () => {
  test('finds _id', () => {
    expect(documentId(obj(['name', str('x')], ['_id', oid]))).toEqual(oid);
  });

  test('is undefined without one', () => {
    expect(documentId(obj(['name', str('x')]))).toBeUndefined();
    expect(documentId(int32(1))).toBeUndefined();
  });
});

describe('formatShell', () => {
  test('writes BSON types as shell helpers', () => {
    expect(formatShell({ t: 'objectId', v: '65a000000000000000000001' })).toBe('ObjectId("65a000000000000000000001")');
    expect(formatShell({ t: 'int64', v: '5' })).toBe('NumberLong("5")');
    expect(formatShell({ t: 'int32', v: '5' })).toBe('5');
    expect(formatShell({ t: 'double', v: '5.0' })).toBe('5.0');
    expect(formatShell({ t: 'decimal128', v: '1.10' })).toBe('NumberDecimal("1.10")');
    expect(formatShell({ t: 'date', v: '2024-01-31T12:00:00Z' })).toBe('ISODate("2024-01-31T12:00:00Z")');
  });

  test('keeps formatEditable layout for containers', () => {
    const v: DocValue = { t: 'array', items: [{ t: 'objectId', v: '65a000000000000000000001' }, { t: 'int32', v: '1' }] };
    expect(formatShell(v)).toBe('[\n  ObjectId("65a000000000000000000001"),\n  1\n]');
  });
});

describe('inlinePreview', () => {
  const s = (v: string): DocValue => ({ t: 'string', v });
  test('object lists its fields within max', () => {
    const doc: DocValue = {
      t: 'object',
      entries: [['street', s('10 Main Street')], ['city', s('Lisbon')], ['country', s('Portugal')], ['zip', s('1000-001')]],
    };
    const text = inlinePreview(doc);
    expect(text).toBe('{ street: "10 Main Street", city: "Lisbon", … }');
    expect(text.length).toBeLessThanOrEqual(60);
    expect(inlinePreview(doc, 40).length).toBeLessThanOrEqual(40);
    expect(inlinePreview(doc, 40)).toBe('{ street: "10 Main Street", … }');
  });
  test('short object is not truncated', () => {
    expect(inlinePreview({ t: 'object', entries: [['a', { t: 'int32', v: '1' }]] })).toBe('{ a: 1 }');
  });
  test('array lists items', () => {
    expect(inlinePreview({ t: 'array', items: [s('beta'), s('newsletter')] })).toBe('["beta", "newsletter"]');
  });
  test('nested containers collapse', () => {
    const doc: DocValue = {
      t: 'object',
      entries: [['o', { t: 'object', entries: [['x', s('1')]] }], ['a', { t: 'array', items: [s('1')] }], ['e', { t: 'object', entries: [] }], ['f', { t: 'array', items: [] }]],
    };
    expect(inlinePreview(doc)).toBe('{ o: {…}, a: […], e: {}, f: [] }');
  });
  test('empty containers', () => {
    expect(inlinePreview({ t: 'object', entries: [] })).toBe('{}');
    expect(inlinePreview({ t: 'array', items: [] })).toBe('[]');
  });
  test('newlines in strings collapse', () => {
    expect(inlinePreview({ t: 'array', items: [s('a\nb')] })).toBe('["a b"]');
  });
  test('scalars match previewText', () => {
    expect(inlinePreview({ t: 'int32', v: '5' })).toBe('5');
  });
  test('a huge array is read only as far as the preview shows', () => {
    let reads = 0;
    const items = new Proxy(
      Array.from({ length: 2_000_000 }, (_, i): DocValue => ({ t: 'int32', v: String(i) })),
      {
        get(target, key, receiver) {
          if (typeof key === 'string' && /^\d+$/.test(key)) reads += 1;
          return Reflect.get(target, key, receiver);
        },
      },
    );
    const text = inlinePreview({ t: 'array', items });
    expect(reads).toBeLessThan(100);
    expect(text.length).toBeLessThanOrEqual(60);
    expect(text.startsWith('[0, 1, 2')).toBe(true);
    expect(text.endsWith(', …]')).toBe(true);
  });
  test('a huge string is cut before it is processed', () => {
    const text = inlinePreview({ t: 'array', items: [s('x'.repeat(5_000_000))] });
    expect(text.length).toBeLessThanOrEqual(60);
  });

  const naiveCollapse = (t: string) => t.replace(/\s*[\r\n]+\s*/g, ' ');
  const naiveQuoted = (t: string, max: number) => {
    const q = JSON.stringify(naiveCollapse(t));
    return q.length > max ? q.slice(0, Math.max(0, max - 1)) + '…' : q;
  };
  const cases = [
    'a' + '\n'.repeat(300) + 'b',
    '\n'.repeat(300) + 'a',
    'a' + '\n'.repeat(300),
    'a' + '\r\n'.repeat(200) + ' \t b',
    'x  y\t\tz',
    'line one\nline two\r\nline three',
    'q'.repeat(500),
    ' '.repeat(400) + 'k' + '\n'.repeat(400) + 'm',
  ];
  test('string output matches collapse-then-truncate', () => {
    for (const text of cases) {
      expect(inlinePreview(s(text))).toBe(naiveQuoted(text, 60));
      // In a list, a string is cut at 40 before the 60 of the whole preview.
      expect(inlinePreview({ t: 'array', items: [s(text)] }, 60)).toBe(`[${naiveQuoted(text, 40)}]`);
    }
    expect(inlinePreview(s('a' + '\n'.repeat(300) + 'b'))).toBe('"a b"');
    expect(inlinePreview({ t: 'array', items: [s('a' + '\n'.repeat(300) + 'b')] })).toBe('["a b"]');
    expect(inlinePreview({ t: 'array', items: [s('\n'.repeat(300) + 'a')] })).toBe('[" a"]');
  });
  test('a very long key is bounded', () => {
    const text = inlinePreview({ t: 'object', entries: [['k'.repeat(10_000), s('v')]] });
    expect(text.length).toBeLessThanOrEqual(60);
    expect(inlinePreview({ t: 'object', entries: [['k'.repeat(20), s('v')]] })).toBe(`{ ${'k'.repeat(20)}: "v" }`);
  });
});

describe('formatShell shell forms', () => {
  const bin = (subtype: number, base64: string): DocValue => ({ t: 'binary', subtype, base64 });
  const uuidB64 = 'ASNFZ4mrze8BI0VniavN7w==';

  test('the editor text uses the forms the shell parser reads back', () => {
    expect(formatShell({ t: 'timestamp', seconds: 1700000000, increment: 3 })).toBe('Timestamp(1700000000, 3)');
    expect(formatShell({ t: 'minKey' })).toBe('MinKey()');
    expect(formatShell({ t: 'maxKey' })).toBe('MaxKey()');
    expect(formatShell({ t: 'regex', pattern: 'a[/]b\\/c', options: 'im' })).toBe('/a[/]b\\/c/im');
    expect(formatShell(bin(4, uuidB64))).toBe('UUID("01234567-89ab-cdef-0123-456789abcdef")');
  });

  test('a regex the literal cannot carry keeps its wrapper in the editor text', () => {
    expect(formatShell({ t: 'regex', pattern: 'a/b', options: '' })).toBe(
      '{"$regularExpression": {"pattern": "a/b", "options": ""}}',
    );
    expect(formatShell({ t: 'regex', pattern: 'a\nb', options: '' })).toContain('$regularExpression');
    // Not in the shared fixture: the driver sorts options, so no loaded document has these.
    expect(formatShell({ t: 'regex', pattern: 'a', options: 'mi' })).toContain('"options": "mi"');
  });

  test('forms the parser cannot read stay wrappers in the editor text', () => {
    expect(formatShell(bin(0, 'AQID'))).toContain('$binary');
    expect(formatShell({ t: 'double', v: 'NaN' })).toBe('{"$numberDouble": "NaN"}');
  });

  test('paste text uses mongosh forms for every type that has one', () => {
    const paste = (v: DocValue) => formatShell(v, { forPaste: true });
    expect(paste(bin(0, 'AQID'))).toBe('BinData(0, "AQID")');
    expect(paste(bin(128, 'AQID'))).toBe('BinData(128, "AQID")');
    expect(paste(bin(4, uuidB64))).toBe('UUID("01234567-89ab-cdef-0123-456789abcdef")');
    expect(paste({ t: 'double', v: 'NaN' })).toBe('NaN');
    expect(paste({ t: 'double', v: 'Infinity' })).toBe('Infinity');
    expect(paste({ t: 'double', v: '-Infinity' })).toBe('-Infinity');
    expect(paste({ t: 'regex', pattern: 'a/b', options: 'i' })).toBe('/a\\/b/i');
    expect(paste({ t: 'array', items: [{ t: 'minKey' }, bin(0, 'AQID')] })).toBe('[\n  MinKey(),\n  BinData(0, "AQID")\n]');
  });

  test('types with no shell literal keep their EJSON', () => {
    expect(formatShell({ t: 'undefined' }, { forPaste: true })).toBe('{"$undefined": true}');
    expect(formatShell({ t: 'other', ejson: '{"$code": "x"}' }, { forPaste: true })).toBe('{"$code": "x"}');
  });
});

describe('tree copy localized', () => {
  const pt = translatorFor('pt-BR').t;
  test('container previews and unnamed documents', () => {
    expect(previewText(obj(['a', int32(1)]), 80, pt)).toBe('{ 1 campo }');
    expect(previewText(arr(int32(1), int32(2)), 80, translatorFor('es').t)).toBe('[ 2 elementos ]');
    expect(flattenTree([obj(['a', int32(1)])], new Set(), pt)[0]?.key).toBe('Documento 1');
  });
});
