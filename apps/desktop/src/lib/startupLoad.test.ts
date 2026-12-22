import { describe, expect, test } from 'bun:test';
import type { WorkspaceState, WorkspaceTab } from '../types';
import { createWorkspaceGuard, loadStartup } from './startupLoad';

const tab = (id: string, databaseId: string): WorkspaceTab => ({
  id,
  type: 'sql_editor',
  title: id,
  databaseId,
  sqlContent: `select '${id}'`,
});

const workspace = (over: Partial<WorkspaceState> = {}): WorkspaceState => ({
  tabs: [],
  activeTabId: null,
  currentConnectionId: null,
  activeTabByConnection: {},
  ...over,
});

const stored = workspace({
  tabs: [tab('a1', 'a'), tab('b1', 'b')],
  activeTabByConnection: { a: 'a1', b: 'b1' },
});

function disk(initial: WorkspaceState) {
  const state = { value: initial, writes: 0 };
  const guard = createWorkspaceGuard(async (next) => {
    state.value = next;
    state.writes += 1;
  });
  return { state, guard };
}

describe('loadStartup', () => {
  test('returns every part when all of them load', async () => {
    const result = await loadStartup({
      settings: async () => 'settings',
      workspace: async () => stored,
    });
    expect(result.values).toEqual({ settings: 'settings', workspace: stored });
    expect(result.errors).toEqual({});
  });

  test('keeps the workspace when an unrelated part fails', async () => {
    const result = await loadStartup({
      connections: async (): Promise<string[]> => {
        throw 'unknown variant `newdb`';
      },
      settings: (): Promise<string> => {
        throw new Error('settings');
      },
      workspace: async () => stored,
    });
    expect(result.values).toEqual({ workspace: stored });
    expect(result.errors).toEqual({
      connections: 'unknown variant `newdb`',
      settings: new Error('settings'),
    });
  });

  test('reports a failure that carries no error value', async () => {
    const result = await loadStartup({ history: () => Promise.reject(undefined) });
    expect('history' in result.errors).toBe(true);
    expect('history' in result.values).toBe(false);
  });
});

describe('createWorkspaceGuard', () => {
  test('never writes before the stored workspace was read', async () => {
    const { state, guard } = disk(stored);
    await guard.save(workspace());
    await guard.save(workspace({ tabs: [tab('new', 'a')], currentConnectionId: 'a' }));
    expect(state.value).toBe(stored);
    expect(state.writes).toBe(0);
    expect(guard.loaded).toBe(false);
  });

  test('writes once the stored workspace was read', async () => {
    const { state, guard } = disk(stored);
    expect(guard.adopt(stored, null)).toBe(stored);
    expect(state.writes).toBe(0);
    const next = workspace({ tabs: [tab('a2', 'a')] });
    await guard.save(next);
    expect(state.value).toBe(next);
  });

  test('a later load adds the tabs opened meanwhile to the stored ones and saves both', () => {
    const { state, guard } = disk(stored);
    const session = workspace({
      tabs: [tab('a2', 'a')],
      activeTabByConnection: { a: 'a2' },
    });
    const merged = guard.adopt(stored, session);
    expect(merged?.tabs.map((t) => t.id)).toEqual(['a1', 'b1', 'a2']);
    expect(merged?.activeTabByConnection).toEqual({ a: 'a2', b: 'b1' });
    expect(state.value).toBe(merged as WorkspaceState);
  });

  test('refuses a load that finishes while a connection is open', async () => {
    const { state, guard } = disk(stored);
    const session = workspace({ tabs: [tab('a2', 'a')], currentConnectionId: 'a' });
    expect(guard.adopt(stored, session)).toBeNull();
    await guard.save(session);
    expect(guard.loaded).toBe(false);
    expect(state.value).toBe(stored);
  });

  test('ignores a second load, which would bring back closed tabs', () => {
    const { state, guard } = disk(stored);
    guard.adopt(stored, null);
    expect(guard.adopt(stored, workspace({ tabs: [tab('b1', 'b')] }))).toBeNull();
    expect(guard.loaded).toBe(true);
    expect(state.writes).toBe(0);
  });
});
