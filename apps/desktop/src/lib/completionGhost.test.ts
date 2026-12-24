import { describe, expect, test } from 'bun:test';
import { indentWithTab } from '@codemirror/commands';
import { EditorState } from '@codemirror/state';
import { keymap } from '@codemirror/view';
import { acceptSuggestion, completionGhost, ghostLabel, stillSuggests } from './completionGhost';

describe('ghostLabel', () => {
  test('shows only the rest when the suggestion continues the typed text', () => {
    expect(ghostLabel('cust', 'customer_id')).toBe('omer_id');
    expect(ghostLabel('u.cust', 'u.customer_id')).toBe('omer_id');
  });

  test('shows the whole suggestion when nothing is typed yet', () => {
    expect(ghostLabel('', 'customer_id')).toBe('customer_id');
  });

  test('shows the replacement when accepting rewrites the typed text', () => {
    expect(ghostLabel('us', 'public.users')).toBe(' → public.users');
    expect(ghostLabel('us', '"Users"')).toBe(' → "Users"');
  });

  test('quotes the app adds around a name do not count as a rewrite', () => {
    expect(ghostLabel('cust', '"customer_id"')).toBe('omer_id');
    expect(ghostLabel('u.cust', 'u."customer_id"')).toBe('omer_id');
    expect(ghostLabel('cust', '[customer_id]')).toBe('omer_id');
    expect(ghostLabel('"cust', '"customer_id"')).toBe('omer_id"');
    expect(ghostLabel('us', '"public"."users"')).toBe(' → "public"."users"');
  });

  test('a case change is a replacement, not a continuation', () => {
    expect(ghostLabel('CUST', 'customer_id')).toBe(' → customer_id');
  });

  test('is empty when accepting would change nothing', () => {
    expect(ghostLabel('users', 'users')).toBe('');
  });
});

describe('stillSuggests', () => {
  test('holds while typing continues the suggestion or its last name', () => {
    expect(stillSuggests('custo', 'customer_id')).toBe(true);
    expect(stillSuggests('USE', 'public.users')).toBe(true);
    expect(stillSuggests('public.us', 'public.users')).toBe(true);
  });

  test('ignores identifier quoting for every engine', () => {
    expect(stillSuggests('us', '"shop"."Users"')).toBe(true);
    expect(stillSuggests('us', '`shop`.`users`')).toBe(true);
    expect(stillSuggests('[us', '[dbo].[users]')).toBe(true);
  });

  test('fails once the typed text diverges, ends or is erased', () => {
    expect(stillSuggests('up', 'public.users')).toBe(false);
    expect(stillSuggests('users ', 'public.users')).toBe(false);
    expect(stillSuggests('', 'public.users')).toBe(false);
  });
});

describe('completionGhost', () => {
  test('takes Tab ahead of indentWithTab and leaves Shift-Tab to it', () => {
    const state = EditorState.create({ extensions: [keymap.of([indentWithTab]), completionGhost] });
    const tabs = state.facet(keymap).flat().filter((binding) => binding.key === 'Tab');
    expect(tabs[0].run).toBe(acceptSuggestion);
    expect(tabs[0].shift).toBeUndefined();
    expect(tabs[1]).toBe(indentWithTab);
  });
});
