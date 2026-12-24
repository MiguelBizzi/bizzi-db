import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import * as core from '@db/core';
import type { DocValue } from '@db/shared';
import { editText, editTree, showText } from '../jsonTree/draft';
import { setAt } from '../jsonTree/treeEdit';
import { isPathLocked } from '../jsonTree/treeView';
import { bsonFormat } from './bsonFormat';
import { formatShell } from './docTree';
import {
  documentDraftText,
  isDocumentPathLocked,
  openDocumentDraft,
  saveDocument,
  type DocumentEditorRequest,
} from './documentEditor';

const document: DocValue = {
  t: 'object',
  entries: [
    ['_id', { t: 'object', entries: [['region', { t: 'string', v: 'eu' }]] }],
    ['visits', { t: 'int64', v: '5' }],
  ],
};
const edit: DocumentEditorRequest = { mode: 'edit', document, readOnly: false };
const insert: DocumentEditorRequest = { mode: 'insert', text: '{\n  \n}' };

let spies: { mockRestore(): void }[] = [];
afterEach(() => {
  spies.forEach((spy) => spy.mockRestore());
  spies = [];
});

describe('opening a document', () => {
  test('an existing one opens as a tree, without writing its text', () => {
    const format = spyOn(bsonFormat, 'formatText');
    spies.push(format);
    const draft = openDocumentDraft(edit);
    expect([draft.mode, draft.tree]).toEqual(['tree', document]);
    expect(format).not.toHaveBeenCalled();
  });

  test('a new one opens as the text it was given', () => {
    const draft = openDocumentDraft(insert);
    expect([draft.mode, draft.text]).toEqual(['text', '{\n  \n}']);
  });
});

describe('the text to save', () => {
  test('an untouched tree is written as Text shows it', () => {
    const draft = openDocumentDraft(edit);
    expect(documentDraftText(draft)).toBe(formatShell(document));
    expect(documentDraftText(showText(draft, bsonFormat))).toBe(formatShell(document));
  });

  test('is what is on screen in each mode', () => {
    const next = setAt(document, ['visits'], { t: 'int64', v: '6' });
    const edited = editTree(openDocumentDraft(edit), next);
    expect(documentDraftText(edited)).toBe(formatShell(next));
    expect(documentDraftText(editText(showText(edited, bsonFormat), '{ typed'))).toBe('{ typed');
  });
});

describe('locked paths', () => {
  const locked = (mode: DocumentEditorRequest['mode'], path: (string | number)[]) =>
    isPathLocked(path, (at) => isDocumentPathLocked(mode, at));

  test('_id and what is in it, in an existing document only', () => {
    expect(locked('edit', ['_id'])).toBe(true);
    expect(locked('edit', ['_id', 'region'])).toBe(true);
    expect(locked('insert', ['_id'])).toBe(false);
  });

  test('the document itself, but not its other fields', () => {
    for (const mode of ['edit', 'insert'] as const) {
      expect(locked(mode, [])).toBe(true);
      expect(locked(mode, ['visits'])).toBe(false);
      expect(locked(mode, ['address', '_id'])).toBe(false);
    }
  });
});

describe('saving', () => {
  function host(request: DocumentEditorRequest) {
    const state = {
      current: request as DocumentEditorRequest | null,
      staged: [] as [DocValue, DocValue][],
      inserted: [] as string[],
      insertError: undefined as string | undefined,
      closed: 0,
    };
    const actions = {
      current: () => state.current,
      stage: (original: DocValue, edited: DocValue) => void state.staged.push([original, edited]),
      insert: async (text: string) => {
        state.inserted.push(text);
        await Promise.resolve();
        return { error: state.insertError };
      },
      close: () => {
        state.closed++;
        state.current = null;
      },
    };
    return { state, save: (text: string) => saveDocument(request, text, actions) };
  }
  const parsesTo = (value: Promise<DocValue>) => spies.push(spyOn(core, 'documentValueParse').mockReturnValue(value));

  test('stages what the server read, then closes', async () => {
    const edited = setAt(document, ['visits'], { t: 'int64', v: '6' });
    parsesTo(Promise.resolve(edited));
    const { state, save } = host(edit);
    expect(await save('text')).toBeNull();
    expect([state.staged, state.closed]).toEqual([[[document, edited]], 1]);
  });

  test('a read-only document stages nothing, whatever asked for it', async () => {
    parsesTo(Promise.resolve(document));
    const { state, save } = host({ mode: 'edit', document, readOnly: true });
    expect(await save('text')).toBeNull();
    expect([state.staged, state.closed]).toEqual([[], 0]);
  });

  test('a refused document stays open', async () => {
    parsesTo(Promise.reject(new Error('bad')));
    const { state, save } = host(edit);
    await expect(save('text')).rejects.toThrow('bad');
    expect([state.staged, state.closed]).toEqual([[], 0]);
  });

  test.each([null, insert])('nothing is staged once %j replaced the editor while the text was read', async (now) => {
    const { promise, resolve } = Promise.withResolvers<DocValue>();
    parsesTo(promise);
    const { state, save } = host(edit);
    const saving = save('text');
    state.current = now;
    resolve(document);
    expect(await saving).toBeNull();
    expect([state.staged, state.closed]).toEqual([[], 0]);
  });

  test('inserts the text as typed, then closes', async () => {
    const { state, save } = host(insert);
    expect(await save('{ a: 1 }')).toBeNull();
    expect([state.inserted, state.closed]).toEqual([['{ a: 1 }'], 1]);
  });

  test('a refused insert returns its error and stays open', async () => {
    const { state, save } = host(insert);
    state.insertError = 'Document failed validation';
    expect(await save('{}')).toBe('Document failed validation');
    expect(state.closed).toBe(0);
  });

  test('an insert that ends after its editor closed leaves the next editor open', async () => {
    const { state, save } = host(insert);
    const saving = save('{}');
    state.current = edit;
    await saving;
    expect([state.current, state.closed]).toEqual([edit, 0]);
  });

  test('a closed editor inserts nothing', async () => {
    const { state, save } = host(insert);
    await save('{}');
    await save('{}');
    expect(state.inserted).toEqual(['{}']);
  });
});
