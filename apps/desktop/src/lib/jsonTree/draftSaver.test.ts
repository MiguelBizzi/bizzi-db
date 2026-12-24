import { describe, expect, test } from 'bun:test';
import { draftSaver } from './draftSaver';
import { editText, editTree, openDraft, showText, type TreeDraft } from './draft';
import { jsonFormat, type TreeFormat } from './format';
import { parseJsonTree } from './parseJson';

function host(value: unknown, draft: TreeDraft, format: TreeFormat = jsonFormat) {
  const state = {
    draft: draft as TreeDraft | null,
    saved: [] as unknown[],
    closed: 0,
  };
  const save = draftSaver({
    format,
    original: value,
    current: () => state.draft,
    onInvalid: (next) => void (state.draft = next),
    onSave: (saved) => void state.saved.push(saved),
    onClose: () => {
      state.closed++;
      state.draft = null;
    },
  });
  return { state, save };
}

/** Parses when told to, like the server parser behind MongoDB. */
function heldFormat() {
  const waiting: (() => void)[] = [];
  const format: TreeFormat = {
    ...jsonFormat,
    parseText: async (text) => {
      await new Promise<void>((resolve) => waiting.push(resolve));
      return parseJsonTree(text);
    },
  };
  return { format, waiting, release: () => waiting.splice(0).forEach((resolve) => resolve()) };
}

const typed = (text: string, value = '{"a":1}') => editText(showText(openDraft(jsonFormat, value), jsonFormat), text);

describe('saving a value', () => {
  test('text stays text with every digit, and the dialog closes', async () => {
    const value = '{"id": 9007199254740993, "a": 1}';
    const { state, save } = host(value, typed('{"id": 9007199254740993, "a": 2}', value));
    await save();
    expect(state).toEqual({ draft: null, saved: ['{"id":9007199254740993,"a":2}'], closed: 1 });
  });

  test('an object stays an object', async () => {
    const value = { a: 1 };
    const { state, save } = host(value, editTree(openDraft(jsonFormat, value), parseJsonTree('{"a":2}')));
    await save();
    expect(state.saved).toEqual([{ a: 2 }]);
  });

  test.each(['{"a":1}', { a: 1 }])('an untouched or laid out again %j closes without saving', async (value) => {
    const opened = openDraft(jsonFormat, value);
    for (const draft of [opened, showText(opened, jsonFormat), editText(showText(opened, jsonFormat), '{ "a":\n1 }')]) {
      const { state, save } = host(value, draft);
      await save();
      expect([state.saved, state.closed]).toEqual([[], 1]);
    }
  });

  test('unreadable text stays open with its error', async () => {
    const { state, save } = host('{"a":1}', typed('{"a": }'));
    await save();
    expect([state.saved, state.closed]).toEqual([[], 0]);
    expect([state.draft?.text, state.draft?.error?.key]).toEqual(['{"a": }', 'table.json.errors.expectedValue']);
  });

  test('a number an object cannot hold stays open with its error', async () => {
    const { state, save } = host({ a: 1 }, typed('{"a": 9007199254740993}'));
    await save();
    expect([state.saved, state.closed]).toEqual([[], 0]);
    expect([state.draft?.mode, state.draft?.text]).toEqual(['text', '{"a": 9007199254740993}']);
    expect(state.draft?.error?.key).toBe('table.json.errors.tooPrecise');
  });
});

describe('while the text is being read', () => {
  test('asking twice saves once', async () => {
    const { format, waiting, release } = heldFormat();
    const { state, save } = host('{"a":1}', typed('{"a":2}'), format);
    const saves = [save(), save()];
    expect(waiting).toHaveLength(1);
    release();
    await Promise.all(saves);
    await save();
    expect([state.saved, state.closed]).toEqual([['{"a":2}'], 1]);
  });

  test('typing on drops the old value, and the new one can be saved at once', async () => {
    const { format, release } = heldFormat();
    const { state, save } = host('{"a":1}', typed('{"a":2}'), format);
    const first = save();
    state.draft = editText(state.draft!, '{"a":23}');
    const second = save();
    release();
    await Promise.all([first, second]);
    expect([state.saved, state.closed]).toEqual([['{"a":23}'], 1]);
  });

  test.each(['{"a":2}', '{"a": }'])('closing drops %s', async (text) => {
    const { format, release } = heldFormat();
    const { state, save } = host('{"a":1}', typed(text), format);
    const saving = save();
    state.draft = null;
    release();
    await saving;
    expect(state).toEqual({ draft: null, saved: [], closed: 0 });
  });

  test('a failure that is not about the value is passed on, and saving can be tried again', async () => {
    let calls = 0;
    const format: TreeFormat = {
      ...jsonFormat,
      parseText: async (text) => {
        if (calls++ === 0) throw new TypeError('broken');
        return parseJsonTree(text);
      },
    };
    const { state, save } = host('{"a":1}', typed('{"a":2}'), format);
    await expect(save()).rejects.toThrow(TypeError);
    await save();
    expect(state.saved).toEqual(['{"a":2}']);
  });
});
