import { describe, expect, test } from 'bun:test';
import type { DocValue } from '@db/shared';
import { MessageError } from '../messageError';
import { draftToSave, editText, editTree, openDraft, openTextDraft, settledDraft, showText, showTree, type TreeDraft } from './draft';
import { jsonFormat, type TreeFormat } from './format';
import { parseJsonTree, TreeParseError } from './parseJson';
import { setAt } from './treeEdit';

const set = (draft: TreeDraft, key: string, v: string): TreeDraft =>
  editTree(draft, setAt(draft.tree as DocValue, [key], { t: 'double', v }));

const errorLine = (draft: TreeDraft) => (draft.error as TreeParseError).line;

/** Settles on a later task, like the server parser behind MongoDB. */
const delayedFormat: TreeFormat = {
  ...jsonFormat,
  parseText: async (text) => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    return parseJsonTree(text);
  },
};

const formats: [string, TreeFormat][] = [
  ['json', jsonFormat],
  ['delayed parser', delayedFormat],
];

describe('opening', () => {
  test('opens in Tree and formats the text only when asked', () => {
    const draft = openDraft(jsonFormat, '{"a":1}');
    expect([draft.mode, draft.text, draft.error]).toEqual(['tree', '', null]);
    expect(draft.tree).toEqual(parseJsonTree('{"a":1}'));
    expect(draft.initial).toBe(draft.tree);
    expect(showText(draft, jsonFormat).text).toBe('{\n  "a": 1\n}');
  });

  test('unreadable text opens in Text with its line', () => {
    const draft = openDraft(jsonFormat, '{"a": }');
    expect([draft.mode, draft.text, errorLine(draft)]).toEqual(['text', '{"a": }', 1]);
    expect([draft.initial, draft.tree]).toEqual([null, null]);
  });

  test('text nested too deep opens in Text with the error', () => {
    const text = '['.repeat(10_000) + ']'.repeat(10_000);
    const draft = openDraft(jsonFormat, text);
    expect([draft.mode, draft.text, draft.error?.key]).toEqual(['text', text, 'table.json.errors.tooDeep']);
  });

  test('a text draft opens in Text without an error', () => {
    const draft = openTextDraft('{}');
    expect(draft).toEqual({ mode: 'text', initial: null, tree: null, text: '{}', textTree: null, error: null });
  });

  test('an error other than a parse error is rethrown', () => {
    const format: TreeFormat = {
      ...jsonFormat,
      toTree: () => {
        throw new TypeError('broken');
      },
    };
    expect(() => openDraft(format, '{}')).toThrow(TypeError);
  });
});

describe.each(formats)('switching with %s', (_, format) => {
  test('invalid text blocks the way back to Tree and is kept', async () => {
    const typed = editText(showText(openDraft(format, '{"a":1}'), format), '{\n "a": \n}');
    const next = await showTree(typed, format);
    expect([next.mode, next.text, errorLine(next)]).toEqual(['text', typed.text, 3]);
    expect(next.tree).toBe(typed.tree);
    expect(typed.error).toBeNull();
  });

  test('typing clears the error', async () => {
    const blocked = await showTree(openTextDraft('{'), format);
    expect(blocked.error).not.toBeNull();
    expect(editText(blocked, '{}').error).toBeNull();
  });

  test('edits cross in both directions', async () => {
    const edited = showText(set(openDraft(format, '{"a":1}'), 'a', '2'), format);
    expect([edited.mode, edited.text]).toEqual(['text', '{\n  "a": 2\n}']);

    const back = await showTree(editText(edited, '{"a":3}'), format);
    expect([back.mode, back.tree, back.error]).toEqual(['tree', parseJsonTree('{"a":3}'), null]);
  });

  test('switching without a change keeps the typed layout', async () => {
    const typed = editText(showText(openDraft(format, '{"a":1}'), format), '{"a":   2}');
    expect(showText(await showTree(typed, format), format).text).toBe('{"a":   2}');
  });

  test('a tree edit replaces the typed layout', async () => {
    const typed = editText(showText(openDraft(format, '{"a":1}'), format), '{"a":   2}');
    const edited = set(await showTree(typed, format), 'a', '3');
    expect(showText(edited, format).text).toBe('{\n  "a": 3\n}');
  });

  test('a tree edit that is undone keeps the typed layout', async () => {
    const typed = editText(showText(openDraft(format, '{"a":1}'), format), '{"a":   2}');
    const undone = set(set(await showTree(typed, format), 'a', '3'), 'a', '2');
    expect(showText(undone, format).text).toBe('{"a":   2}');
  });

  test('text that already stands for a tree is not parsed again', async () => {
    let parses = 0;
    const counting: TreeFormat = {
      ...format,
      parseText: (text) => {
        parses++;
        return format.parseText(text);
      },
    };
    const text = showText(openDraft(counting, '{"a":1}'), counting);
    expect((await showTree(text, counting)).tree).toBe(text.tree);
    expect(parses).toBe(0);
    await showTree(editText(text, '{}'), counting);
    expect(parses).toBe(1);
  });

  test('a result is dropped when the draft changed while it was parsed', async () => {
    const asked = editText(showText(openDraft(format, '{"a":1}'), format), '{"a":2}');
    const parsed = await showTree(asked, format);
    expect(settledDraft(asked, asked, parsed)).toBe(parsed);
    const typed = editText(asked, '{"a":23}');
    expect(settledDraft(typed, asked, parsed)).toBe(typed);
  });
});

test('editing the tree of a draft in Text throws instead of losing the edit', () => {
  const draft = showText(openDraft(jsonFormat, '{"a":1}'), jsonFormat);
  expect(() => set(draft, 'a', '2')).toThrow('Text mode');
});

describe.each(formats)('saving with %s', (_, format) => {
  const opened = () => openDraft(format, '{"a":1}');
  const unchanged = { kind: 'unchanged' } as const;

  test('saving without a change is unchanged in both modes', async () => {
    expect(await draftToSave(opened(), format)).toEqual(unchanged);
    expect(await draftToSave(showText(opened(), format), format)).toEqual(unchanged);
  });

  test('saving after an edit is undone is unchanged in both modes', async () => {
    const undone = set(set(opened(), 'a', '2'), 'a', '1');
    expect(await draftToSave(undone, format)).toEqual(unchanged);

    const text = showText(opened(), format);
    const retyped = editText(editText(text, '{"a":2}'), text.text);
    expect(await draftToSave(retyped, format)).toEqual(unchanged);
  });

  test('laying the text out again is unchanged in both modes', async () => {
    const typed = editText(showText(opened(), format), '{ "a" :\n1 }');
    expect(await draftToSave(typed, format)).toEqual(unchanged);
    expect(await draftToSave(await showTree(typed, format), format)).toEqual(unchanged);
  });

  test('a change is saved from both modes', async () => {
    const save = { kind: 'save', tree: parseJsonTree('{"a":2}') } as const;
    expect(await draftToSave(set(opened(), 'a', '2'), format)).toEqual(save);
    expect(await draftToSave(editText(showText(opened(), format), '{"a":2}'), format)).toEqual(save);
  });

  test('unreadable text is invalid, in Text with its error and the typed text', async () => {
    const typed = editText(showText(opened(), format), '{"a": }');
    const result = await draftToSave(typed, format);
    if (result.kind !== 'invalid') throw new Error(result.kind);
    expect([result.draft.mode, result.draft.text, errorLine(result.draft)]).toEqual(['text', '{"a": }', 1]);
    expect(typed.error).toBeNull();
  });

  test('with nothing to compare against, readable text is saved', async () => {
    const save = { kind: 'save', tree: parseJsonTree('{}') } as const;
    expect(await draftToSave(openTextDraft('{}'), format)).toEqual(save);
    expect(await draftToSave(editText(openDraft(format, '{'), '{}'), format)).toEqual(save);
  });

  test('a value left unreadable is invalid', async () => {
    const result = await draftToSave(openDraft(format, '{'), format);
    expect(result.kind).toBe('invalid');
  });
});

describe('a parser failure that is not a parse error', () => {
  const format: TreeFormat = {
    ...jsonFormat,
    parseText: async () => {
      throw new MessageError('table.json.readFailed');
    },
  };
  const typed = openTextDraft('{}');

  test('is rethrown when going back to Tree', async () => {
    await expect(showTree(typed, format)).rejects.toThrow(MessageError);
  });

  test('is rethrown when saving', async () => {
    await expect(draftToSave(typed, format)).rejects.toThrow(MessageError);
  });
});
