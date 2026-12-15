import { describe, expect, test } from 'bun:test';
import { findCommandText } from './findCommand';

describe('findCommandText', () => {
  test('a collection named like a property is reached with a dot', () => {
    expect(findCommandText('users', '{ "a": 1 }')).toBe('db.users.find({ "a": 1 })');
    expect(findCommandText('$log_2', '{}')).toBe('db.$log_2.find({})');
  });

  test('other names go through getCollection', () => {
    expect(findCommandText('odd keys', '')).toBe('db.getCollection("odd keys").find({})');
    expect(findCommandText('system.views', '{}')).toBe('db.getCollection("system.views").find({})');
    expect(findCommandText('2024', '{}')).toBe('db.getCollection("2024").find({})');
    expect(findCommandText('say "hi"', '{}')).toBe('db.getCollection("say \\"hi\\"").find({})');
  });

  test('a name that is also a database method goes through getCollection', () => {
    expect(findCommandText('stats', '{}')).toBe('db.getCollection("stats").find({})');
  });

  test('an empty filter finds every document', () => {
    expect(findCommandText('users', '  \n ')).toBe('db.users.find({})');
  });

  test('the filter keeps its lines, trimmed', () => {
    expect(findCommandText('users', '\n{\n  "_id": ObjectId("65a000000000000000000001")\n}\n')).toBe(
      'db.users.find({\n  "_id": ObjectId("65a000000000000000000001")\n})',
    );
  });
});
