import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { createAppearance } from './appearance';
import { fakeMedia, fakeRoot, fakeStorage } from './fakes.testing';

const script = readFileSync(new URL('../../../public/theme-boot.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../../../index.html', import.meta.url), 'utf8');

function boot(data: Record<string, string>, systemDark: boolean) {
  const root = fakeRoot();
  const run = new Function('document', 'localStorage', 'matchMedia', script);
  run({ documentElement: root }, fakeStorage(data), () => fakeMedia(systemDark));
  return root;
}

function applied(stored: Record<string, unknown>, systemDark: boolean) {
  const root = fakeRoot();
  const storage = fakeStorage({ 'bizzi.appearance': JSON.stringify(stored) });
  createAppearance({
    root,
    storage,
    systemDark: fakeMedia(systemDark),
    setNativeTheme: () => {},
    nextFrame: () => {},
  }).start();
  return { root, data: storage.data };
}

describe('theme-boot.js', () => {
  test.each([
    ['Grove light', { themeId: 'grove', mode: 'light' }, true],
    ['Grove system on a light desktop', { themeId: 'grove', mode: 'system' }, false],
    ['Grove system on a dark desktop', { themeId: 'grove', mode: 'system' }, true],
  ])('paints %s as the app does', (_name, stored, systemDark) => {
    const app = applied(stored, systemDark);
    const booted = boot(app.data, systemDark);
    expect([...booted.classes]).toEqual([...app.root.classes]);
    expect(booted.vars).toEqual(app.root.vars);
    expect(Object.keys(booted.vars).length).toBeGreaterThan(30);
  });

  test('follows the desktop as it is now, not as it was last time', () => {
    const { data } = applied({ themeId: 'grove', mode: 'system' }, true);
    const booted = boot(data, false);
    expect(booted.classes.has('dark')).toBe(false);
    expect(booted.vars).toEqual(applied({ themeId: 'grove', mode: 'system' }, false).root.vars);
  });

  test('leaves the page dark with empty storage', () => {
    const booted = boot({}, false);
    expect([...booted.classes]).toEqual([...applied({}, false).root.classes]);
    expect(booted.vars).toEqual({});
  });

  test.each(['{', 'null', '7', '{"mode":"sepia"}', '{"mode":"light"}', '{"mode":"dark","dark":3}'])(
    'does not throw on %p',
    (raw) => {
      expect(() => boot({ 'bizzi.appearance.boot': raw }, true)).not.toThrow();
    }
  );

  test('sets only custom properties', () => {
    const booted = boot({ 'bizzi.appearance.boot': '{"mode":"dark","dark":{"display":"none","--card":"red"}}' }, true);
    expect(booted.vars).toEqual({ '--card': 'red' });
  });

  test('loads in the head, before the app', () => {
    const head = html.slice(0, html.indexOf('</head>'));
    expect(head).toContain('<script src="/theme-boot.js"></script>');
    expect(html).toContain('<html lang="en" class="dark">');
  });
});
