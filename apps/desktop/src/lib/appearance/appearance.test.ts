import { describe, expect, test } from 'bun:test';
import { APPEARANCE_BOOT_KEY, APPEARANCE_KEY, createAppearance } from './appearance';
import { DEFAULT_APPEARANCE, resolveAppearance, type ModePreference } from './preferences';
import { fakeMedia, fakeRoot, fakeStorage } from './fakes.testing';

interface Setup {
  stored?: Record<string, string>;
  systemDark?: boolean;
  broken?: boolean;
}

function setup({ stored = {}, systemDark = true, broken = false }: Setup = {}) {
  const root = fakeRoot();
  const media = fakeMedia(systemDark);
  const storage = fakeStorage(stored);
  const native: (string | null)[] = [];
  const frames: (() => void)[] = [];
  const failing = {
    getItem: () => {
      throw new Error('denied');
    },
    setItem: () => {
      throw new Error('denied');
    },
  };
  const appearance = createAppearance({
    root,
    storage: broken ? failing : storage,
    systemDark: media,
    setNativeTheme: (theme) => native.push(theme),
    nextFrame: (callback) => frames.push(callback),
  });
  appearance.start();
  const runFrame = () => frames.splice(0).forEach((callback) => callback());
  const set = (mode: ModePreference, themeId = 'bizzi') =>
    appearance.update((current) => ({ ...current, mode, themeId }));
  return { appearance, root, media, storage, native, set, runFrame };
}

describe('createAppearance', () => {
  test('the defaults keep class dark and write no variable', () => {
    const { root } = setup({ systemDark: false });
    expect(root.classes.has('dark')).toBe(true);
    expect(root.vars).toEqual({});
  });

  test('starts from the stored preferences', () => {
    const stored = { [APPEARANCE_KEY]: JSON.stringify({ mode: 'light', themeId: 'grove' }) };
    const { root, appearance } = setup({ stored });
    expect(root.classes.has('dark')).toBe(false);
    expect(root.vars['--background']).toBe('oklch(0.978 0.0074 95)');
    expect(appearance.getMode()).toBe('light');
  });

  test('Light removes class dark', () => {
    const { root, set } = setup();
    set('light');
    expect(root.classes.has('dark')).toBe(false);
  });

  test('going back to Bizzi removes every variable Grove set', () => {
    const { root, set } = setup();
    set('dark', 'grove');
    expect(Object.keys(root.vars).length).toBeGreaterThan(30);
    set('dark', 'bizzi');
    expect(root.vars).toEqual({});
  });

  test('removes what the boot script wrote when the preferences no longer ask for it', () => {
    const boot = { mode: 'dark', light: { '--card': 'oklch(1 0 0)' }, dark: { '--background': 'oklch(0 0 0)' } };
    const root = fakeRoot();
    root.style.setProperty('--background', 'oklch(0 0 0)');
    createAppearance({
      root,
      storage: fakeStorage({ [APPEARANCE_KEY]: '{', [APPEARANCE_BOOT_KEY]: JSON.stringify(boot) }),
      systemDark: fakeMedia(true),
      setNativeTheme: () => {},
      nextFrame: () => {},
    }).start();
    expect(root.vars).toEqual({});
  });

  test('a system change applies under Match system', () => {
    const { root, media, set, appearance } = setup();
    set('system');
    let notified = 0;
    appearance.subscribe(() => notified++);
    media.change(false);
    expect(root.classes.has('dark')).toBe(false);
    expect(appearance.getMode()).toBe('light');
    expect(notified).toBe(1);
  });

  test('a system change does nothing under Light or Dark', () => {
    for (const mode of ['light', 'dark'] as const) {
      const { root, media, set } = setup();
      set(mode);
      media.change(false);
      media.change(true);
      expect(root.classes.has('dark')).toBe(mode === 'dark');
    }
  });

  test('a preview wins over the preference and over the system, and is not stored', () => {
    const { root, media, set, appearance, storage } = setup();
    set('system');
    appearance.setPreviewMode('light');
    expect(root.classes.has('dark')).toBe(false);
    expect(appearance.getMode()).toBe('light');
    media.change(false);
    media.change(true);
    expect(root.classes.has('dark')).toBe(false);
    expect(appearance.get().mode).toBe('system');
    expect(JSON.parse(storage.data[APPEARANCE_BOOT_KEY]!).mode).toBe('system');
    appearance.setPreviewMode(null);
    expect(root.classes.has('dark')).toBe(true);
  });

  test('stores the preferences and both resolved modes', () => {
    const { set, storage } = setup();
    set('light', 'grove');
    const prefs = { ...DEFAULT_APPEARANCE, mode: 'light' as const, themeId: 'grove' };
    expect(JSON.parse(storage.data[APPEARANCE_KEY]!)).toEqual(prefs);
    expect(JSON.parse(storage.data[APPEARANCE_BOOT_KEY]!)).toEqual({
      mode: 'light',
      light: resolveAppearance(prefs, 'light').vars,
      dark: resolveAppearance(prefs, 'dark').vars,
    });
  });

  test('storage that throws still applies the change', () => {
    const { root, set, appearance } = setup({ broken: true });
    set('light', 'grove');
    expect(root.classes.has('dark')).toBe(false);
    expect(root.vars['--background']).toBeDefined();
    expect(appearance.get().themeId).toBe('grove');
  });

  test('tells the native window the theme, and null for Match system', () => {
    const { native, set } = setup();
    set('system');
    set('light');
    expect(native).toEqual(['dark', null, 'light']);
  });

  test('turns transitions off until two frames after the last change', () => {
    const { root, set, runFrame } = setup();
    runFrame();
    runFrame();
    set('light');
    expect(root.attributes.has('data-theme-switching')).toBe(true);
    runFrame();
    set('dark');
    runFrame();
    expect(root.attributes.has('data-theme-switching')).toBe(true);
    runFrame();
    expect(root.attributes.has('data-theme-switching')).toBe(false);
  });
});
