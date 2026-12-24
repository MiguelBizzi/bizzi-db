import { describe, expect, test } from 'bun:test';
import { DEFAULT_APP_SETTINGS, type AppSettings } from '@db/shared';
import { createSettingsUpdater } from './appSettings';

function backend(initial: AppSettings) {
  let stored = initial;
  return {
    load: async () => stored,
    save: async (next: AppSettings) => {
      await Promise.resolve();
      stored = next;
      return next;
    },
    stored: () => stored,
  };
}

describe('app settings', () => {
  test('warn before destructive commands until the saved settings say otherwise', () => {
    expect(DEFAULT_APP_SETTINGS.warnDestructive).toBe(true);
  });

  test('changing one setting keeps the other', async () => {
    const api = backend({ keychainEnabled: true, warnDestructive: false });
    const update = createSettingsUpdater(api.load, api.save);
    await update({ warnDestructive: true });
    expect(api.stored()).toEqual({ keychainEnabled: true, warnDestructive: true });
    await update({ keychainEnabled: false });
    expect(api.stored()).toEqual({ keychainEnabled: false, warnDestructive: true });
  });

  test('two changes made before the first is saved both stick', async () => {
    const api = backend({ keychainEnabled: false, warnDestructive: true });
    const update = createSettingsUpdater(api.load, api.save);
    await Promise.all([update({ keychainEnabled: true }), update({ warnDestructive: false })]);
    expect(api.stored()).toEqual({ keychainEnabled: true, warnDestructive: false });
  });

  test('a failed save reports the error and does not hold up the next one', async () => {
    const api = backend({ keychainEnabled: false, warnDestructive: true });
    let calls = 0;
    const update = createSettingsUpdater(api.load, async (next) => {
      calls += 1;
      if (calls === 1) throw new Error('no keyring');
      return api.save(next);
    });
    const failed = update({ keychainEnabled: true });
    const next = update({ warnDestructive: false });
    await expect(failed).rejects.toThrow('no keyring');
    await next;
    expect(api.stored()).toEqual({ keychainEnabled: false, warnDestructive: false });
  });
});
