import { describe, expect, test } from 'bun:test';
import {
  changeTextSize,
  CODE_SIZE,
  codeFontStack,
  DEFAULT_APPEARANCE,
  findTheme,
  parseAppearance,
  resetAppearance,
  resetTextSize,
  resolveAppearance,
  resolveMode,
  UI_SIZE,
  type AppearancePreferences,
} from './preferences';
import { cssVariables } from '../indexCss.testing';
import { fontStack } from './fonts';
import { PRESETS } from './presets';
import type { Theme } from './theme';

const grove = PRESETS.find((theme) => theme.id === 'grove')!;

function custom(id: string, patch: Partial<Theme> = {}): Theme {
  return { ...structuredClone(grove), id, name: `Mine ${id}`, ...patch };
}

function parse(value: Record<string, unknown>) {
  return parseAppearance(JSON.stringify(value));
}

const parseThemes = (...customThemes: unknown[]) => parse({ customThemes }).customThemes;

describe('parseAppearance', () => {
  test.each([null, '{', '[]', '"dark"', 'null', '{"mode":7}'])('%p gives the defaults', (raw) => {
    expect(parseAppearance(raw)).toEqual(DEFAULT_APPEARANCE);
  });

  test('has the agreed defaults', () => {
    expect(DEFAULT_APPEARANCE).toEqual({
      mode: 'dark',
      themeId: 'bizzi',
      customThemes: [],
      uiFont: null,
      codeFont: null,
      uiSize: 12,
      codeSize: 12,
    });
    expect(UI_SIZE).toEqual({ min: 11, max: 16, default: 12 });
    expect(CODE_SIZE).toEqual({ min: 10, max: 20, default: 12 });
  });

  test('keeps good values', () => {
    const stored = {
      mode: 'system',
      themeId: 'mine',
      customThemes: [custom('mine')],
      uiFont: 'inter',
      codeFont: 'system:Menlo',
      uiSize: 14,
      codeSize: 18,
    };
    expect(parse(stored)).toEqual(stored as never);
  });

  test('keeps the good fields beside bad ones', () => {
    const parsed = parse({ mode: 'sepia', themeId: 'grove', uiFont: 3, codeFont: '', customThemes: 'x' });
    expect(parsed).toEqual({ ...DEFAULT_APPEARANCE, themeId: 'grove' });
  });

  test('clamps sizes and rejects sizes that are not numbers', () => {
    expect(parse({ uiSize: 400 }).uiSize).toBe(16);
    expect(parse({ uiSize: 1 }).uiSize).toBe(11);
    expect(parse({ uiSize: '12' }).uiSize).toBe(12);
    expect(parse({ uiSize: 13.4 }).uiSize).toBe(13);
    expect(parse({ codeSize: 400 }).codeSize).toBe(20);
    expect(parse({ codeSize: 1 }).codeSize).toBe(10);
  });

  test('drops a malformed theme and keeps its neighbor', () => {
    const broken = [
      null,
      7,
      {},
      custom(''),
      custom('a', { name: '  ' }),
      custom('b', { name: 4 as never }),
      custom('c', { light: undefined }),
      custom('d', { dark: { key: null as never } }),
    ];
    expect(parseThemes(...broken, custom('ok'))).toEqual([custom('ok')]);
  });

  test('drops a theme with a key color parseColor rejects', () => {
    for (const bad of ['red', 'oklch(99 9 0)', 'oklch(0.5 0.1 30); } body {', 5]) {
      const theme = custom('bad');
      theme.dark.key.accent = bad as never;
      expect(parseThemes(theme, custom('ok'))).toEqual([custom('ok')]);
    }
    const missing = custom('bad');
    delete (missing.light.key as Partial<Theme['light']['key']>).border;
    expect(parseThemes(missing)).toEqual([]);
  });

  test('drops only the invalid override and pinned entries', () => {
    const theme = custom('mine');
    theme.dark.overrides = {
      card: 'oklch(0.3 0 0)',
      danger: '#ff0000',
      popover: 'url(x)',
      ring: 3,
      nonsense: 'oklch(0.3 0 0)',
    } as never;
    theme.dark.pinned = ['card', 'nonsense', 4, 'danger', 'card'] as never;
    theme.light.overrides = 'x' as never;
    theme.light.pinned = {} as never;

    const [parsed] = parseThemes(theme);

    expect(parsed!.dark.overrides).toEqual({ card: 'oklch(0.3 0 0)', danger: '#ff0000' });
    expect(parsed!.dark.pinned).toEqual(['card', 'danger']);
    expect(parsed!.light).toEqual({ key: grove.light.key });
  });

  test('replaces bad font fields with the default theme fonts', () => {
    const [partly] = parseThemes(custom('a', { fonts: { sans: 'inter', mono: 2, label: 'serif' } as never }));
    expect(partly!.fonts).toEqual({ sans: 'inter', mono: 'jetbrains-mono', label: 'mono' });
    const [none] = parseThemes(custom('b', { fonts: undefined }));
    expect(none!.fonts).toEqual(PRESETS[0]!.fonts);
  });

  test.each(['url(x)', 'fira-code', 'system:', `system:${'a'.repeat(201)}`, 'system:a\nb'])(
    'drops the font override %p',
    (uiFont) => {
      expect(parse({ uiFont }).uiFont).toBeNull();
    }
  );

  test('validates a code font override against the code role', () => {
    expect(parse({ codeFont: 'inter' }).codeFont).toBeNull();
    expect(parse({ codeFont: 'fira-code' }).codeFont).toBe('fira-code');
  });

  test('replaces an unusable theme font with the Bizzi one', () => {
    const [theme] = parseThemes(custom('a', { fonts: { sans: 'fira-code', mono: 'comic', label: 'sans' } }));
    expect(theme!.fonts).toEqual({ sans: 'geist-mono', mono: 'jetbrains-mono', label: 'sans' });
  });

  test('drops unknown properties', () => {
    const theme = { ...custom('mine'), extra: 'x' };
    expect(parseThemes(theme)).toEqual([custom('mine')]);
  });

  test('drops a custom theme that uses a preset id', () => {
    expect(parseThemes(custom('grove'), custom('bizzi'), custom('ok'))).toEqual([custom('ok')]);
  });

  test('keeps the first of two custom themes with one id', () => {
    const first = custom('mine', { name: 'First' });
    expect(parseThemes(first, custom('mine', { name: 'Second' }))).toEqual([first]);
  });
});

describe('findTheme', () => {
  test('finds presets and custom themes, and falls back to Bizzi', () => {
    const prefs = { ...DEFAULT_APPEARANCE, customThemes: [custom('mine')] };
    expect(findTheme({ ...prefs, themeId: 'grove' })).toBe(grove);
    expect(findTheme({ ...prefs, themeId: 'mine' }).name).toBe('Mine mine');
    expect(findTheme({ ...prefs, themeId: 'gone' }).id).toBe('bizzi');
  });
});

test('resolveMode follows the system only when asked', () => {
  expect(resolveMode('system', true)).toBe('dark');
  expect(resolveMode('system', false)).toBe('light');
  expect(resolveMode('light', true)).toBe('light');
  expect(resolveMode('dark', false)).toBe('dark');
});

describe('resolveAppearance', () => {
  test.each(['light', 'dark'] as const)('writes nothing for the defaults in %s', (mode) => {
    expect(resolveAppearance(DEFAULT_APPEARANCE, mode)).toEqual({ mode, vars: {} });
  });

  test('writes the tokens of another theme', () => {
    const { vars } = resolveAppearance({ ...DEFAULT_APPEARANCE, themeId: 'grove' }, 'dark');
    expect(vars['--background']).toBe('oklch(0.215 0.014 155)');
    expect(vars['--syntax-comment']).toBeDefined();
  });

  test('writes status ramps only when a theme overrides a status', () => {
    const theme = custom('mine');
    theme.dark.overrides = { danger: 'oklch(0.6 0.2 20)' };
    const prefs = { ...DEFAULT_APPEARANCE, customThemes: [theme], themeId: 'mine' };
    expect(resolveAppearance(prefs, 'dark').vars['--color-rose-200']).toBe('oklch(0.9 0.09 20)');
    expect(resolveAppearance(prefs, 'light').vars['--color-rose-200']).toBeUndefined();
  });
});

describe('resolveAppearance interface size', () => {
  const scale = (patch: Partial<typeof DEFAULT_APPEARANCE>) =>
    resolveAppearance({ ...DEFAULT_APPEARANCE, ...patch }, 'dark').vars['--ui-scale'];

  test('scales the interface relative to the default size', () => {
    expect(scale({ uiSize: 15 })).toBe('1.25');
    expect(scale({ uiSize: 15, themeId: 'grove' })).toBe('1.25');
  });

  test('writes no scale at the default size', () => {
    expect(scale({ uiSize: 12 })).toBeUndefined();
    expect(scale({ uiSize: 12, themeId: 'grove' })).toBeUndefined();
  });
});

describe('resolveAppearance code size', () => {
  const size = (patch: Partial<typeof DEFAULT_APPEARANCE>) =>
    resolveAppearance({ ...DEFAULT_APPEARANCE, ...patch }, 'dark').vars['--text-data'];

  test('sets the data text size in pixels, whatever the interface size', () => {
    expect(size({ codeSize: 20 })).toBe('20px');
    expect(size({ codeSize: 10, uiSize: 16, themeId: 'grove' })).toBe('10px');
  });

  test('writes nothing at the default size', () => {
    expect(size({ codeSize: 12 })).toBeUndefined();
    expect(size({ codeSize: 12, uiSize: 16, themeId: 'grove' })).toBeUndefined();
  });
});

describe('changeTextSize', () => {
  const sizes = (uiSize: number, codeSize: number) => ({ ...DEFAULT_APPEARANCE, uiSize, codeSize });

  test('moves both sizes by one', () => {
    expect(changeTextSize(sizes(12, 14), 1)).toEqual(sizes(13, 15));
    expect(changeTextSize(sizes(12, 14), -1)).toEqual(sizes(11, 13));
  });

  test('each size stops at its own limit', () => {
    expect(changeTextSize(sizes(16, 16), 1)).toEqual(sizes(16, 17));
    expect(changeTextSize(sizes(11, 11), -1)).toEqual(sizes(11, 10));
  });

  test('returns the same preferences when neither size can move', () => {
    const largest = sizes(16, 20);
    expect(changeTextSize(largest, 1)).toBe(largest);
  });
});

describe('resetAppearance', () => {
  const changed = {
    mode: 'light',
    themeId: 'mine',
    customThemes: [custom('mine')],
    uiFont: 'inter',
    codeFont: 'system:Menlo',
    uiSize: 14,
    codeSize: 18,
  } as const satisfies AppearancePreferences;

  test('goes back to the first look and keeps custom themes', () => {
    expect(resetAppearance(changed)).toEqual({ ...DEFAULT_APPEARANCE, customThemes: changed.customThemes });
  });

  test.each(Object.keys(changed).filter((name) => name !== 'customThemes') as (keyof AppearancePreferences)[])(
    'resets %s on its own',
    (name) => {
      expect(resetAppearance({ ...DEFAULT_APPEARANCE, [name]: changed[name] })).toEqual(DEFAULT_APPEARANCE);
    }
  );

  test('is the same object when there is nothing to reset, custom themes or not', () => {
    expect(resetAppearance(DEFAULT_APPEARANCE)).toBe(DEFAULT_APPEARANCE);
    const own = { ...DEFAULT_APPEARANCE, customThemes: [custom('mine')] };
    expect(resetAppearance(own)).toBe(own);
  });
});

test('resetTextSize returns both sizes to 12 and keeps the rest', () => {
  const chosen = { ...DEFAULT_APPEARANCE, themeId: 'grove', uiSize: 16, codeSize: 10 };
  expect(resetTextSize(chosen)).toEqual({ ...chosen, uiSize: 12, codeSize: 12 });
  expect(resetTextSize(DEFAULT_APPEARANCE)).toBe(DEFAULT_APPEARANCE);
});

describe('codeFontStack', () => {
  test('is the stack index.css declares by default', () => {
    expect(codeFontStack(DEFAULT_APPEARANCE)).toBe(cssVariables(':root')['font-mono']!);
  });

  test("is the chosen font, else the theme's", () => {
    const theme = custom('mine');
    theme.fonts = { ...theme.fonts, mono: 'source-code-pro' };
    const prefs = { ...DEFAULT_APPEARANCE, customThemes: [theme], themeId: 'mine' };
    expect(codeFontStack(prefs)).toBe(fontStack('source-code-pro', 'code'));
    expect(codeFontStack({ ...prefs, codeFont: 'fira-code' })).toBe(fontStack('fira-code', 'code'));
  });
});

describe('resolveAppearance fonts', () => {
  const fonts = (patch: Partial<typeof DEFAULT_APPEARANCE>) => {
    const { vars } = resolveAppearance({ ...DEFAULT_APPEARANCE, ...patch }, 'dark');
    return {
      sans: vars['--font-sans'],
      mono: vars['--font-mono'],
      label: vars['--font-label'],
    };
  };
  const stack = (id: string, role: 'ui' | 'code' = 'ui') => fontStack(id, role);
  const monoLabels = custom('mine', { fonts: { sans: 'geist', mono: 'fira-code', label: 'mono' } });
  const inMonoLabels = { themeId: 'mine', customThemes: [monoLabels] };

  test('an interface font sets the interface and label fonts only', () => {
    expect(fonts({ uiFont: 'inter' })).toEqual({ sans: stack('inter'), mono: undefined, label: stack('inter') });
  });

  test('a code font on Bizzi also moves its monospaced labels', () => {
    const code = stack('fira-code', 'code');
    expect(fonts({ codeFont: 'fira-code' })).toEqual({ sans: undefined, mono: code, label: code });
  });

  test('a theme writes its own fonts', () => {
    expect(fonts({ themeId: 'grove' })).toEqual({
      sans: stack('geist'),
      mono: stack('source-code-pro', 'code'),
      label: stack('geist'),
    });
    expect(fonts(inMonoLabels)).toEqual({
      sans: stack('geist'),
      mono: stack('fira-code', 'code'),
      label: stack('fira-code', 'code'),
    });
  });

  test('a code font moves labels only when they are monospaced and no interface font is set', () => {
    const code = stack('system:Menlo', 'code');
    expect(fonts({ themeId: 'grove', codeFont: 'system:Menlo' }).label).toBe(stack('geist'));
    expect(fonts({ ...inMonoLabels, codeFont: 'system:Menlo' }).label).toBe(code);
    expect(fonts({ ...inMonoLabels, codeFont: 'system:Menlo', uiFont: 'inter' })).toEqual({
      sans: stack('inter'),
      mono: code,
      label: stack('inter'),
    });
  });

  test('switching theme keeps the override', () => {
    for (const themeId of ['bizzi', 'grove', 'cobalt']) {
      expect(fonts({ themeId, uiFont: 'ibm-plex-sans' }).sans).toBe(stack('ibm-plex-sans'));
    }
  });
});
