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
  const writes: string[] = [];
  const page = new EventTarget();
  let timer: { run: () => void; ms: number } | null = null;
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
    storage: broken
      ? failing
      : {
          getItem: storage.getItem,
          setItem: (key, value) => {
            writes.push(key);
            storage.setItem(key, value);
          },
        },
    systemDark: media,
    setNativeTheme: (theme) => native.push(theme),
    nextFrame: (callback) => frames.push(callback),
    page,
    delay: (run, ms) => {
      const own = { run, ms };
      timer = own;
      return () => {
        if (timer === own) timer = null;
      };
    },
  });
  appearance.start();
  const runFrame = () => frames.splice(0).forEach((callback) => callback());
  const set = (mode: ModePreference, themeId = 'bizzi') =>
    appearance.update((current) => ({ ...current, mode, themeId }));
  const runTimer = () => {
    const due = timer;
    timer = null;
    due?.run();
  };
  const waiting = () => timer?.ms ?? null;
  return { appearance, root, media, storage, native, set, runFrame, writes, page, runTimer, waiting };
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

  test.each([
    ['system', []],
    ['dark', ['dark']],
    ['light', ['light']],
  ] as const)('a start under %s sends the native window %j', (mode, sent) => {
    const { native } = setup({ stored: { [APPEARANCE_KEY]: JSON.stringify({ mode }) } });
    expect(native).toEqual([...sent]);
  });

  test('tells the native window only when its theme changes', () => {
    const { native, set, appearance } = setup();
    set('dark', 'grove');
    set('dark', 'clay');
    appearance.setPreviewMode('light');
    set('dark', 'grove');
    appearance.setPreviewMode(null);
    expect(native).toEqual(['dark', 'light', 'dark']);
  });

  test('setting the preview it already has does nothing', () => {
    const { appearance } = setup();
    let notified = 0;
    appearance.subscribe(() => notified++);
    appearance.setPreviewMode(null);
    appearance.setPreviewMode('light');
    appearance.setPreviewMode('light');
    expect(notified).toBe(1);
  });

  test('a change that returns the same preferences does nothing', () => {
    const { appearance, writes } = setup();
    let notified = 0;
    appearance.subscribe(() => notified++);
    writes.length = 0;
    appearance.update((current) => current);
    expect([notified, writes]).toEqual([0, []]);
  });
});

describe('what start returns', () => {
  const starting = (mode: ModePreference, setNativeTheme: () => unknown) => {
    let settled = false;
    const done = createAppearance({
      root: fakeRoot(),
      storage: fakeStorage({ [APPEARANCE_KEY]: JSON.stringify({ mode }) }),
      systemDark: fakeMedia(true),
      setNativeTheme,
      nextFrame: () => {},
    })
      .start()
      .then(() => {
        settled = true;
      });
    return { done, isSettled: () => settled };
  };

  test('waits for the native theme', async () => {
    const native = Promise.withResolvers<void>();
    const { done, isSettled } = starting('light', () => native.promise);
    await Bun.sleep(0);
    expect(isSettled()).toBe(false);
    native.resolve();
    await done;
  });

  test('also resolves when the native theme fails', async () => {
    await starting('light', () => Promise.reject(new Error('denied'))).done;
  });

  test('waits for nothing under Match system', async () => {
    await starting('system', () => new Promise(() => {})).done;
  });
});

describe('toggleMode', () => {
  test('sets the opposite of the mode that shows, and stores it', () => {
    const { appearance, storage } = setup();
    appearance.toggleMode();
    expect(appearance.getMode()).toBe('light');
    expect(JSON.parse(storage.data[APPEARANCE_KEY]!).mode).toBe('light');
    appearance.toggleMode();
    expect(appearance.get().mode).toBe('dark');
  });

  test('leaves Match system for the opposite of what the system shows', () => {
    const { appearance, media } = setup({ systemDark: false });
    appearance.update((p) => ({ ...p, mode: 'system' }));
    appearance.toggleMode();
    expect(appearance.get().mode).toBe('dark');
    media.change(true);
    media.change(false);
    expect(appearance.getMode()).toBe('dark');
  });

  test('flips a preview too, and ends it', () => {
    const { appearance, root } = setup();
    appearance.setPreviewMode('light');
    appearance.toggleMode();
    expect(root.classes.has('dark')).toBe(true);
    expect(appearance.get().mode).toBe('dark');
    appearance.setPreviewMode(null);
    expect(appearance.getMode()).toBe('dark');
  });
});

describe('saving while editing', () => {
  const editing = () => {
    const context = setup();
    const drag = (themeId: string) =>
      context.appearance.update((current) => ({ ...current, themeId }), { saveLater: true });
    const storedTheme = () => JSON.parse(context.storage.data[APPEARANCE_KEY] ?? '{}').themeId;
    const bootBackground = () => JSON.parse(context.storage.data[APPEARANCE_BOOT_KEY]!).dark['--background'];
    context.set('dark', 'clay');
    context.writes.length = 0;
    return { ...context, drag, storedTheme, bootBackground };
  };
  const background = (themeId: string) =>
    resolveAppearance({ ...DEFAULT_APPEARANCE, themeId }, 'dark').vars['--background'];

  test('applies at once and writes once, 150 ms after the last change', () => {
    const { drag, root, writes, runTimer, waiting, storedTheme, bootBackground } = editing();
    drag('grove');
    drag('harbor');
    expect(root.vars['--background']).toBe(background('harbor'));
    expect(writes).toEqual([]);
    expect(waiting()).toBe(150);
    runTimer();
    expect(writes).toEqual([APPEARANCE_KEY, APPEARANCE_BOOT_KEY]);
    expect(storedTheme()).toBe('harbor');
    expect(bootBackground()).toBe(background('harbor'));
  });

  test('flush writes what is waiting, once', () => {
    const { drag, appearance, writes, runTimer, storedTheme } = editing();
    drag('grove');
    appearance.flush();
    expect(storedTheme()).toBe('grove');
    writes.length = 0;
    appearance.flush();
    runTimer();
    expect(writes).toEqual([]);
  });

  test('leaving the page writes what is waiting', () => {
    const { drag, page, storedTheme, writes } = editing();
    page.dispatchEvent(new Event('pagehide'));
    expect(writes).toEqual([]);
    drag('grove');
    page.dispatchEvent(new Event('pagehide'));
    expect(storedTheme()).toBe('grove');
  });

  test('an immediate change replaces a waiting one, which cannot come back', () => {
    const { drag, set, runTimer, waiting, writes, storedTheme, bootBackground } = editing();
    drag('grove');
    set('dark', 'harbor');
    expect(waiting()).toBeNull();
    expect(writes).toEqual([APPEARANCE_KEY, APPEARANCE_BOOT_KEY]);
    runTimer();
    expect(storedTheme()).toBe('harbor');
    expect(bootBackground()).toBe(background('harbor'));
  });

  test('a preview or a system change does not write the boot record ahead of the preferences', () => {
    const { drag, appearance, media, set, writes } = editing();
    set('system', 'clay');
    writes.length = 0;
    drag('grove');
    appearance.setPreviewMode('light');
    appearance.setPreviewMode(null);
    media.change(false);
    expect(writes).toEqual([]);
  });
});
