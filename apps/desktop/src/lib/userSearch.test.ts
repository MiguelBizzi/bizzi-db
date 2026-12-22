import { describe, expect, test } from 'bun:test';
import type { PlatformSection } from '@db/shared';
import { RUST_MESSAGES } from './rustMessages';
import { createUserSearch, type UserSearchState } from './userSearch';

const section = (name: string): PlatformSection => ({
  id: 'auth',
  metrics: [],
  items: [{ kind: 'user', name, details: { id: name } }],
});

function setup() {
  const asked: { id: string; term: string; answer: (value: PlatformSection) => void; fail: (cause: unknown) => void }[] = [];
  const states: (UserSearchState | undefined)[] = [];
  const { search, refresh } = createUserSearch(
    (id, term) => new Promise((answer, fail) => asked.push({ id, term, answer, fail })),
    (state) => states.push(state),
  );
  return { asked, states, search, refresh };
}

describe('createUserSearch', () => {
  test('a search is loading until its answer', async () => {
    const { asked, states, search } = setup();
    const done = search('c1', '  ana ');
    expect(states.at(-1)).toEqual({ term: 'ana', loading: true });
    expect(asked[0]).toMatchObject({ id: 'c1', term: 'ana' });
    asked[0].answer(section('ana'));
    await done;
    expect(states.at(-1)).toEqual({ term: 'ana', loading: false, section: section('ana') });
  });

  test('only the latest search is shown', async () => {
    const { asked, states, search } = setup();
    const first = search('c1', 'ana');
    const second = search('c1', 'bia');
    asked[1].answer(section('bia'));
    await second;
    asked[0].answer(section('ana'));
    await first;
    expect(states.at(-1)?.section?.items[0].name).toBe('bia');
  });

  test('an empty term ends the search and drops a late answer', async () => {
    const { asked, states, search } = setup();
    const first = search('c1', 'ana');
    await search('c1', ' ');
    asked[0].answer(section('ana'));
    await first;
    expect(states.at(-1)).toBeUndefined();
    expect(asked).toHaveLength(1);
  });

  test('a refresh repeats the search and keeps its users in sight, and a failure does not', async () => {
    const { asked, states, search, refresh } = setup();
    const first = search('c1', 'ana');
    asked[0].answer(section('ana'));
    await first;
    const again = refresh('c1');
    expect(states.at(-1)).toEqual({ term: 'ana', loading: true, section: section('ana') });
    asked[1].fail('gone');
    await again;
    expect(states.at(-1)).toEqual({ term: 'ana', loading: false, failure: { cause: 'gone' } });
  });

  test('the users of another connection are not kept', async () => {
    const { asked, states, search, refresh } = setup();
    const first = search('c1', 'ana');
    asked[0].answer(section('ana'));
    await first;
    await refresh('c2');
    expect(states.at(-1)).toBeUndefined();
    void search('c2', 'ana');
    expect(states.at(-1)).toEqual({ term: 'ana', loading: true });
    expect(asked).toHaveLength(2);
  });

  test('a refresh shows the users as the applied change left them', async () => {
    const { asked, states, search, refresh } = setup();
    const first = search('c1', 'ana');
    asked[0].answer(section('ana'));
    await first;
    const again = refresh('c1');
    expect(asked[1]).toMatchObject({ id: 'c1', term: 'ana' });
    asked[1].answer({ ...section('ana'), items: [] });
    await again;
    expect(states.at(-1)?.section?.items).toEqual([]);
  });

  test('a refresh does not repeat a search that took too long, and the user can', async () => {
    const { asked, states, search, refresh } = setup();
    const [tooSlow] = Object.entries(RUST_MESSAGES).find(([, key]) => key === 'errors.rust.userSearchTooSlow')!;
    const first = search('c1', 'ana');
    asked[0].fail(tooSlow);
    await first;
    const before = states.length;
    await refresh('c1');
    expect({ asked: asked.length, states: states.length }).toEqual({ asked: 1, states: before });
    void search('c1', 'ana');
    expect(asked).toHaveLength(2);
  });

  test('a refresh without a search asks nothing', async () => {
    const { asked, refresh } = setup();
    await refresh('c1');
    expect(asked).toHaveLength(0);
  });
});
