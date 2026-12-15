import { describe, expect, test } from 'bun:test';
import { findCommandText } from './findCommand';

describe('findCommandText', () => {
  test('every name goes through getCollection, which no database member shadows', () => {
    expect(findCommandText('users', '{ "a": 1 }')).toBe('db.getCollection("users").find({ "a": 1 })');
    expect(findCommandText('odd keys', '')).toBe('db.getCollection("odd keys").find({})');
    expect(findCommandText('constructor', '{}')).toBe('db.getCollection("constructor").find({})');
    expect(findCommandText('system.views', '{}')).toBe('db.getCollection("system.views").find({})');
    expect(findCommandText('say "hi"', '{}')).toBe('db.getCollection("say \\"hi\\"").find({})');
  });

  test('an empty filter finds every document', () => {
    expect(findCommandText('users', '  \n ')).toBe('db.getCollection("users").find({})');
  });

  test('the filter keeps its lines, trimmed', () => {
    expect(findCommandText('users', '\n{\n  "_id": ObjectId("65a000000000000000000001")\n}\n')).toBe(
      'db.getCollection("users").find({\n  "_id": ObjectId("65a000000000000000000001")\n})',
    );
  });
});
