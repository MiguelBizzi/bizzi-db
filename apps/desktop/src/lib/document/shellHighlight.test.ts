import { describe, expect, test } from 'bun:test';
import { shellTokenMarks } from './shellHighlight';

const marked = (text: string) => shellTokenMarks(text).map(({ from, to, cls }) => [text.slice(from, to), cls]);

describe('shellTokenMarks', () => {
  test('shellTokenMarks colors operators, db, methods, helpers', () => {
    const text = 'db.users.find({ _id: ObjectId("a"), age: { $gt: 30 } }).sort({ age: -1 }).limit(5)';
    expect(marked(text)).toEqual([
      ['db', 'keyword'],
      ['find', 'function'],
      ['ObjectId', 'type'],
      ['$gt', 'keyword'],
      ['sort', 'function'],
      ['limit', 'function'],
    ]);
    expect(marked('db.getCollection("a b").aggregate([{ $match: { at: ISODate("x") } }])')).toEqual([
      ['db', 'keyword'],
      ['getCollection', 'function'],
      ['aggregate', 'function'],
      ['$match', 'keyword'],
      ['ISODate', 'type'],
    ]);
    expect(marked('db["x"].updateOne({}, { $set: { n: NumberLong(1), d: NumberDecimal("1"), u: UUID("x") } })')).toEqual([
      ['db', 'keyword'],
      ['updateOne', 'function'],
      ['$set', 'keyword'],
      ['NumberLong', 'type'],
      ['NumberDecimal', 'type'],
      ['UUID', 'type'],
    ]);
  });

  test('only keys, standalone db and called methods are marked', () => {
    // `$age` as a value is a field reference, `x.db` is a property and `users.find` is not called.
    expect(marked('{ a: "$age", b: x.db, c: users.find }')).toEqual([]);
    expect(marked('{ v: MinKey(), w: MaxKey(), t: Timestamp(1, 2), i: NumberInt(3), b: BinData(0, "") }').map(([w]) => w)).toEqual([
      'MinKey',
      'MaxKey',
      'Timestamp',
      'NumberInt',
      'BinData',
    ]);
  });

  test('marks skip strings and comments', () => {
    const text = `// db.users.find({ $gt: 1 })
/* ObjectId("x") */
db.users.find({ name: "db.users.find({ $gt: ObjectId() })", s: 'x $in: 1', q: \`$or: db\` })`;
    expect(marked(text)).toEqual([
      ['db', 'keyword'],
      ['find', 'function'],
    ]);
  });

  test('positions are offsets into the text', () => {
    const text = '  db.c.find({ $or: [] })';
    const marks = shellTokenMarks(text);
    expect(marks[0]).toEqual({ from: 2, to: 4, cls: 'keyword' });
    expect(marks[2]).toEqual({ from: 14, to: 17, cls: 'keyword' });
  });
});
