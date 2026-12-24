import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import * as core from '@db/core';
import type { DocValue } from '@db/shared';
import { translatorFor } from '../../i18n';
import { TreeParseError } from '../jsonTree/parseJson';
import { bsonFormat } from './bsonFormat';
import { MISSING_FIELD, REMOVE_FIELD } from './documentCell';

const document: DocValue = {
  t: 'object',
  entries: [
    ['n', { t: 'int64', v: '5' }],
    ['_id', { t: 'objectId', v: 'a'.repeat(24) }],
    ['at', { t: 'date', v: '2024-01-31T12:00:00.000Z' }],
    ['nested', { t: 'object', entries: [['list', { t: 'array', items: [{ t: 'string', v: 'x' }] }]] }],
  ],
};

const text = `{
  "n": NumberLong("5"),
  "_id": ObjectId("${'a'.repeat(24)}"),
  "at": ISODate("2024-01-31T12:00:00.000Z"),
  "nested": {
    "list": [
      "x"
    ]
  }
}`;

let parse: ReturnType<typeof spyOn<typeof core, 'documentValueParse'>> | undefined;
afterEach(() => parse?.mockRestore());

describe('bsonFormat', () => {
  test('shell text round-trips through the server parser', async () => {
    parse = spyOn(core, 'documentValueParse').mockResolvedValue(document);
    expect(bsonFormat.formatText(await bsonFormat.parseText(text))).toBe(text);
    expect(parse).toHaveBeenCalledWith(text);
  });

  test('a rejected parse keeps the server message and its line in every locale', async () => {
    const message = 'expected a value at line 3, column 7';
    parse = spyOn(core, 'documentValueParse').mockRejectedValue(message);
    const error = await bsonFormat.parseText('{').catch((e) => e);
    expect(error).toBeInstanceOf(TreeParseError);
    expect(error.line).toBe(3);
    expect(error.message).toBe(message);
    expect(error.text(translatorFor('pt-BR').t)).toBe(message);
  });

  test('the tree is the value itself', () => {
    expect(bsonFormat.toTree(document)).toBe(document);
    expect(bsonFormat.fromTree(document, {})).toBe(document);
    expect(bsonFormat.mayBeRounded(document, document)).toBe(false);
  });

  test('a value that is not BSON cannot become a tree but still has text', () => {
    expect(() => bsonFormat.toTree({ city: 'Porto' })).toThrow(TreeParseError);
    expect(() => bsonFormat.toTree(MISSING_FIELD)).toThrow(TreeParseError);
    expect(bsonFormat.rawText({ city: 'Porto' })).toBe('{\n  "city": "Porto"\n}');
    expect(bsonFormat.rawText('x')).toBe('x');
    expect(bsonFormat.rawText(MISSING_FIELD)).toBe('');
    expect(bsonFormat.rawText(REMOVE_FIELD)).toBe('');
  });

  test('types without an inline editor have no kind', () => {
    expect(bsonFormat.kindOf({ t: 'binary', subtype: 0, base64: '' })).toBeUndefined();
    expect(bsonFormat.kindOf({ t: 'regex', pattern: 'a', options: '' })).toBeUndefined();
    expect(bsonFormat.kindOf({ t: 'timestamp', seconds: 1, increment: 1 })).toBeUndefined();
    expect(bsonFormat.kindOf({ t: 'int64', v: '1' })).toBe('int64');
    expect(bsonFormat.kindOf(document)).toBe('object');
    expect(bsonFormat.kindOf({ t: 'array', items: [] })).toBe('array');
  });

  test('labels, kinds and reading follow BSON', () => {
    expect(bsonFormat.typeLabel({ t: 'int64', v: '1' })).toBe('Int64');
    expect(bsonFormat.kinds.map((k) => k.label)).toEqual([
      'String',
      'Int32',
      'Int64',
      'Double',
      'Decimal128',
      'Boolean',
      'Null',
      'ObjectId',
      'Date',
      'Object',
      'Array',
    ]);
    expect(bsonFormat.readValue('5', 'int64')).toEqual({ t: 'int64', v: '5' });
    expect(bsonFormat.readValue('', 'object')).toEqual({ t: 'object', entries: [] });
    expect(bsonFormat.readValue('', 'array')).toEqual({ t: 'array', items: [] });
    expect(() => bsonFormat.readValue('x', 'int32')).toThrow('Int32 must be a whole number.');
    expect(bsonFormat.title).toBe('table.json.titleValue');
  });
});
