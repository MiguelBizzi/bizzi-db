import { describe, expect, test } from 'bun:test';
import { tEn, translatorFor } from '../../i18n';
import { filterCompletions, sampleShellFields, shellCompletions, shellCollectionAt } from './shellComplete';

const ctx = {
  collections: ['users', 'orders', 'system.profile', 'odd name'],
  fields: [
    { path: 'age', types: ['int', 'double'] },
    { path: 'address.city', types: ['string'] },
    { path: 'name', types: ['string'] },
  ],
};

const at = (text: string, context = ctx) => shellCompletions(text, text.length, context);
const labels = (text: string, context = ctx) => at(text, context)?.options.map((o) => o.label) ?? [];

describe('shellCompletions', () => {
  test('after db. offers collections and db helpers', () => {
    const result = at('db.')!;
    expect(result.from).toBe(3);
    expect(labels('db.')).toEqual(
      expect.arrayContaining(['users', 'orders', 'system.profile', 'getCollection', 'runCommand', 'adminCommand', 'getCollectionNames']),
    );
    expect(labels('db.')).not.toContain('odd name');
  });

  test('filters by the typed prefix and reports where it starts', () => {
    const result = at('db.us')!;
    expect(result.from).toBe(3);
    expect(result.options.map((o) => o.label)).toEqual(['users']);
  });

  test('after db.<collection>. offers the shell methods', () => {
    const found = labels('db.users.');
    expect(found).toEqual(expect.arrayContaining(['find', 'findOne', 'aggregate', 'insertMany', 'getIndexes', 'drop']));
    expect(at('db.users.fi')!.options.map((o) => o.label)).toEqual(['find', 'findOne', 'find({})']);
    expect(labels('db.users.find')).toEqual(['findOne', 'find({})']);
  });

  test('methods follow bracket and getCollection access too', () => {
    expect(labels('db["odd name"].')).toContain('find');
    expect(labels("db.getCollection('odd name').ag")).toEqual(['aggregate', 'aggregate([])']);
  });

  test('dotted collection names complete as a whole', () => {
    expect(labels('db.system.')).toEqual(['system.profile']);
    expect(labels('db.system.profile.')).toContain('find');
  });

  test('after a find call offers the cursor chain', () => {
    expect(labels('db.users.find({ age: 1 }).')).toEqual(['sort', 'limit', 'skip', 'project', 'projection']);
    expect(labels('db.users.find({}).sort({ a: 1 }).li')).toEqual(['limit']);
    expect(at('db.users.aggregate([]).')).toBeNull();
  });

  test('chain on a following line belongs to the statement above', () => {
    expect(labels('db.users.find({})\n  .')).toContain('sort');
  });

  test('field paths complete in key position, quoted when they are not identifiers', () => {
    const result = at('db.users.find({ a')!;
    expect(result.options.map((o) => o.label)).toEqual(['age', 'address.city']);
    expect(result.options[1].apply).toBe('"address.city"');
    expect(result.options[0].apply).toBeUndefined();
    expect(result.from).toBe('db.users.find({ '.length);
    expect(labels('db.users.find({ name: 1, ')).toEqual(['age', 'address.city', 'name']);
  });

  test('no field completion in value position', () => {
    expect(at('db.users.find({ age: ')).toBeNull();
  });

  test('operators after $', () => {
    expect(labels('db.users.find({ age: { $g')).toEqual(['$gt', '$gte']);
    expect(labels('db.users.updateOne({}, { $')).toEqual(expect.arrayContaining(['$set', '$unset', '$inc']));
    expect(labels('db.users.find({ $')).toEqual(expect.arrayContaining(['$and', '$or', '$nor']));
  });

  test('aggregate stage keys at the stage level only', () => {
    expect(labels('db.users.aggregate([{ $')).toEqual(
      expect.arrayContaining(['$match', '$group', '$lookup', '$facet']),
    );
    expect(labels('db.users.aggregate([{ $')).not.toContain('$gt');
    expect(labels('db.users.aggregate([{ $match: { age: { $g')).toEqual(['$gt', '$gte']);
    expect(labels('db.users.aggregate([{ $group: { _id: "$a", n: { $s')).toContain('$sum');
  });

  test('statement keywords', () => {
    expect(labels('us')).toEqual(['use']);
    expect(labels('sh')).toEqual(['show dbs', 'show collections']);
    expect(at('select')).toBeNull();
  });

  test('only the current statement counts', () => {
    expect(labels('use shop;\ndb.us')).toEqual(['users']);
    expect(labels('db.users.aggregate([{}])\ndb.users.')).toContain('find');
  });

  test('nothing inside strings or comments', () => {
    expect(at('db.users.find({ name: "db.')).toBeNull();
    expect(at('// db.')).toBeNull();
  });

  test('works from the middle of the text', () => {
    const text = 'db.us\ndb.orders.find()';
    const result = shellCompletions(text, 5, ctx)!;
    expect(result.options.map((o) => o.label)).toEqual(['users']);
  });
});

describe('completion details', () => {
  const option = (text: string, label: string, context = ctx) =>
    at(text, context)?.options.find((o) => o.label === label);

  test('completions carry detail and boost', () => {
    expect(option('db.', 'users')).toMatchObject({ type: 'collection', detail: 'collection', boost: 5 });
    expect(option('db.users.', 'find')).toMatchObject({ type: 'method', detail: 'find(filter, projection)', boost: 4 });
    expect(option('db.users.find({}).', 'sort')).toMatchObject({ type: 'method', boost: 4 });
    expect(option('db.users.find({}).', 'sort')!.detail).toBeTruthy();
    expect(option('db.users.find({ age: { $g', '$gt')).toMatchObject({ type: 'operator', detail: 'greater than', boost: 3 });
    expect(option('db.users.updateOne({}, { $', '$set')!.detail).toBeTruthy();
  });

  test('ranks by boost, then by where the prefix matches, and drops exact matches', () => {
    const local = { collections: ['address'], fields: [{ path: 'address', types: ['object'] }, { path: 'home.address', types: ['string'] }] };
    expect(labels('db.address.find({ ad', local)).toEqual(['address', 'home.address']);
    expect(labels('db.address.find({ address', local)).toEqual(['home.address']);
  });

  test('field completion shows types', () => {
    expect(option('db.users.find({ a', 'age')).toMatchObject({ type: 'field', detail: 'int | double', boost: 10 });
    expect(option('db.users.find({ a', 'address.city')).toMatchObject({ detail: 'string', apply: '"address.city"' });
    const fieldsFirst = at('db.users.find({ ')!.options;
    expect(fieldsFirst.every((o) => o.type === 'field')).toBe(true);
  });

  test('aggregation stage completion', () => {
    expect(option('db.users.aggregate([{ $', '$match')).toMatchObject({ type: 'operator', detail: 'filter documents' });
    expect(option('db.users.aggregate([{ $', '$group')!.detail).toBeTruthy();
    expect(labels('db.users.aggregate([{ $l')).toEqual(['$limit', '$lookup']);
    expect(labels('db.users.aggregate([{ $match: {}}, { $so')).toEqual(['$sort']);
  });

  test('snippet places caret inside braces', () => {
    const snippets = at('db.users.')!.options.filter((o) => o.detail === 'snippet');
    expect(snippets.map((o) => o.label)).toEqual([
      'find({})',
      'aggregate([])',
      'updateOne({}, { $set: {} })',
      'insertOne({})',
      'countDocuments({})',
    ]);
    for (const snippet of snippets) expect(snippet.type).toBe('keyword');
    const find = snippets[0];
    expect(find.apply).toBe('find({})');
    expect(find.apply!.slice(0, find.caret)).toBe('find({');
    const update = snippets[2];
    expect(update.apply!.slice(0, update.caret)).toBe('updateOne({');
    const aggregate = snippets[1];
    expect(aggregate.apply!.slice(0, aggregate.caret)).toBe('aggregate([');
    expect(labels('db["odd name"].ins')).toEqual(['insertOne', 'insertMany', 'insertOne({})']);
  });
});

describe('filterCompletions', () => {
  const fields = ctx.fields;
  const found = (text: string) => filterCompletions(text, text.length, fields);

  test('fields and query operators in an Advanced filter', () => {
    expect(found('{ a')!.options.map((o) => o.label)).toEqual(['age', 'address.city']);
    expect(found('{ a')!.from).toBe(2);
    expect(found('{ age: { $g')!.options.map((o) => [o.label, o.detail])).toEqual([
      ['$gt', 'greater than'],
      ['$gte', 'greater than or equal'],
    ]);
    expect(found('{ $')!.options.map((o) => o.label)).toEqual(expect.arrayContaining(['$and', '$or']));
    expect(found('{ $')!.options.map((o) => o.label)).not.toContain('$set');
  });

  test('nothing outside key position', () => {
    expect(found('')).toBeNull();
    expect(found('{ age: ')).toBeNull();
    expect(found('{ name: "a')).toBeNull();
  });
});

describe('sampleShellFields', () => {
  test('lists each sampled path with its types, most common first', () => {
    expect(
      sampleShellFields({
        sampled: 10,
        fields: [
          { path: 'age', types: [['string', 2], ['int', 8]], presentIn: 10 },
          { path: 'tags', types: [['array', 3]], presentIn: 3 },
        ],
      }),
    ).toEqual([
      { path: 'age', types: ['int', 'string'] },
      { path: 'tags', types: ['array'] },
    ]);
  });
});

describe('shellCollectionAt', () => {
  test('names the collection the statement at the caret works on', () => {
    expect(shellCollectionAt('db.users.find({ a', 17)).toBe('users');
    expect(shellCollectionAt('db.getCollection("a b").find({', 30)).toBe('a b');
    expect(shellCollectionAt('db["x"].aggregate([{', 20)).toBe('x');
    expect(shellCollectionAt('use shop', 8)).toBeNull();
  });
});

describe('operator descriptions localized', () => {
  const es = translatorFor('es').t;
  const pt = translatorFor('pt-BR').t;
  const detailOf = (text: string, label: string, t = tEn) =>
    filterCompletions(text, text.length, ctx.fields, t)?.options.find((option) => option.label === label)?.detail;

  test('query operators', () => {
    expect(detailOf('{ age: { $g', '$gt')).toBe('greater than');
    expect(detailOf('{ age: { $g', '$gt', es)).toBe('mayor que');
    expect(detailOf('{ age: { $g', '$gte', pt)).toBe('maior ou igual a');
  });

  test('shell stages, collections and snippets', () => {
    const stage = shellCompletions('db.users.aggregate([{ $ma', 25, ctx, pt)?.options.find((o) => o.label === '$match');
    expect(stage?.detail).toBe('filtrar documentos');
    const coll = shellCompletions('db.us', 5, ctx, es)?.options.find((o) => o.label === 'users');
    expect(coll?.detail).toBe('colección');
    const snippet = shellCompletions('db.users.fi', 11, ctx, es)?.options.find((o) => o.label === 'find({})');
    expect(snippet?.detail).toBe('fragmento');
  });

  test('method signatures are code and never change', () => {
    const method = shellCompletions('db.users.fi', 11, ctx, es)?.options.find((o) => o.label === 'find');
    expect(method?.detail).toBe('find(filter, projection)');
  });
});
