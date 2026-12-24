import { describe, expect, test } from 'bun:test';
import { DIALECTS, ENGINES, jsonPath, type PathTarget } from './index';

const scalar: PathTarget = { column: 'meta', path: ['user', 'tags', 0], container: false, jsonColumn: true };
const container: PathTarget = { ...scalar, container: true };

test('PostgreSQL and Supabase offer the arrow and hash operators', () => {
  for (const engine of [DIALECTS.PostgreSQL, DIALECTS.Supabase]) {
    expect(engine.pathExpressions(scalar)).toEqual([
      { label: '->>', text: `"meta"->'user'->'tags'->>0` },
      { label: '#>>', text: `"meta"#>>'{user,tags,0}'` },
    ]);
    expect(engine.pathExpressions(container)).toEqual([
      { label: '->', text: `"meta"->'user'->'tags'->0` },
      { label: '#>', text: `"meta"#>'{user,tags,0}'` },
    ]);
  }
});

test('MySQL offers the column path operators', () => {
  expect(DIALECTS.MySQL.pathExpressions(scalar)).toEqual([{ label: '->>', text: "`meta`->>'$.user.tags[0]'" }]);
  expect(DIALECTS.MySQL.pathExpressions(container)).toEqual([{ label: '->', text: "`meta`->'$.user.tags[0]'" }]);
});

test('SQL Server reads scalars and containers with different functions', () => {
  expect(DIALECTS.SQLServer.pathExpressions(scalar)).toEqual([
    { label: 'JSON_VALUE', text: "JSON_VALUE([meta], N'$.user.tags[0]')" },
  ]);
  expect(DIALECTS.SQLServer.pathExpressions(container)).toEqual([
    { label: 'JSON_QUERY', text: "JSON_QUERY([meta], N'$.user.tags[0]')" },
  ]);
});

test('MongoDB offers one dot path for scalars and containers', () => {
  const expected = [{ label: 'mongosh', text: '"meta.user.tags.0"' }];
  expect(ENGINES.MongoDB.pathExpressions(scalar)).toEqual(expected);
  expect(ENGINES.MongoDB.pathExpressions(container)).toEqual(expected);
});

test('MongoDB starts at the field for a whole document', () => {
  expect(ENGINES.MongoDB.pathExpressions({ ...scalar, column: '' })).toEqual([
    { label: 'mongosh', text: '"user.tags.0"' },
  ]);
});

test('the root has no expression', () => {
  for (const engine of Object.values(ENGINES)) {
    expect(engine.pathExpressions({ ...container, path: [] })).toEqual([]);
  }
});

test('jsonPath quotes keys that are not simple names', () => {
  expect(jsonPath([])).toBe('$');
  expect(jsonPath(['a b', 'c.d', 0, 'ok_1', '0', ''])).toBe('$."a b"."c.d"[0].ok_1."0".""');
  expect(jsonPath(['say "hi"\\'])).toBe('$."say \\"hi\\"\\\\"');
});

test('PostgreSQL escapes literals and array elements', () => {
  const [arrow, hash] = DIALECTS.PostgreSQL.pathExpressions({
    column: 'm',
    path: ["it's", 'a,b', 'NULL'],
    container: false,
    jsonColumn: true,
  });
  expect(arrow!.text).toBe(`"m"->'it''s'->'a,b'->>'NULL'`);
  expect(hash!.text).toBe(`"m"#>>'{"it''s","a,b","NULL"}'`);
});

test('PostgreSQL quotes array elements that would not read back as the key', () => {
  const [, hash] = DIALECTS.PostgreSQL.pathExpressions({
    ...scalar,
    path: [-1, '-1', '0', '', 'null', 'a b', '{x}', 'q"\\', '__proto__'],
  });
  expect(hash!.text).toBe(String.raw`"meta"#>>'{-1,"-1","0","","null","a b","{x}","q\"\\",__proto__}'`);
});

test('PostgreSQL casts a text column', () => {
  const target: PathTarget = { column: 'notes', path: ['a'], container: false, jsonColumn: false };
  for (const engine of [DIALECTS.PostgreSQL, DIALECTS.Supabase]) {
    expect(engine.pathExpressions(target).map((e) => e.text)).toEqual([
      `("notes"::jsonb)->>'a'`,
      `("notes"::jsonb)#>>'{a}'`,
    ]);
  }
});

describe('a text column needs no cast', () => {
  const target: PathTarget = { column: 'notes', path: ['a'], container: false, jsonColumn: false };

  test('on MySQL', () => {
    expect(DIALECTS.MySQL.pathExpressions(target)[0]!.text).toBe("`notes`->>'$.a'");
  });

  test('on SQL Server', () => {
    expect(DIALECTS.SQLServer.pathExpressions(target)[0]!.text).toBe("JSON_VALUE([notes], N'$.a')");
  });
});

test('MySQL doubles backslashes in the literal', () => {
  const [expression] = DIALECTS.MySQL.pathExpressions({
    column: 'm',
    path: ['a"b'],
    container: false,
    jsonColumn: true,
  });
  expect(expression!.text).toBe(String.raw`${'`m`'}->>'$."a\\"b"'`);
});

test('SQL Server doubles quotes and closing brackets', () => {
  const [expression] = DIALECTS.SQLServer.pathExpressions({
    column: 'a]b',
    path: ["it's"],
    container: false,
    jsonColumn: false,
  });
  expect(expression!.text).toBe(`JSON_VALUE([a]]b], N'$."it''s"')`);
});

test('mongosh has no path for a key with a dot or a leading $', () => {
  for (const key of ['a.b', '$set', '']) {
    expect(ENGINES.MongoDB.pathExpressions({ ...scalar, column: '', path: ['user', key] })).toEqual([]);
  }
  expect(ENGINES.MongoDB.pathExpressions({ ...scalar, column: 'a.b' })).toEqual([]);
});

test('mongosh reads the dots of a nested column as steps, but not those of a key below it', () => {
  const nested: PathTarget = { ...scalar, column: 'address.geo', nestedColumn: true, path: ['lat'] };
  expect(ENGINES.MongoDB.pathExpressions(nested)).toEqual([{ label: 'mongosh', text: '"address.geo.lat"' }]);
  for (const key of ['a.b', '$set', '']) {
    expect(ENGINES.MongoDB.pathExpressions({ ...nested, path: [key] })).toEqual([]);
  }
  expect(ENGINES.MongoDB.pathExpressions({ ...nested, column: 'address.$geo' })).toEqual([]);
  expect(ENGINES.MongoDB.pathExpressions({ ...nested, path: [] })).toEqual([]);
});

test('mongosh escapes the string it quotes', () => {
  const [expression] = ENGINES.MongoDB.pathExpressions({ ...scalar, column: '', path: ['say "hi"', 'a$'] });
  expect(expression!.text).toBe(String.raw`"say \"hi\".a$"`);
});
