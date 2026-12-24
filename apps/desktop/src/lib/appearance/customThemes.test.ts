import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { indexCss } from '../indexCss.testing';
import { contrast, parseColor } from './color';
import {
  ADVANCED_GROUPS,
  contrastWarnings,
  createCustomTheme,
  deleteTheme,
  editKeyColor,
  isCustomTheme,
  KEY_TOKENS,
  newThemeId,
  renameTheme,
  setKeyColor,
  setOverride,
  THEME_NAME_LENGTH,
  UNDRAWN_TOKENS,
  type ColorName,
  type KeyColorEdit,
} from './customThemes';
import { DEFAULT_APPEARANCE, parseAppearance, type AppearancePreferences } from './preferences';
import { PRESETS } from './presets';
import { deriveTokens, KEY_COLORS, STATUS, STATUS_FAMILIES, TOKENS, type KeyColors, type Mode, type Theme, type Token } from './theme';

const MODES: Mode[] = ['light', 'dark'];
const ID = 'custom-1';
const copyName = (source: string, n: number) => (n === 1 ? `${source} copy` : `${source} copy ${n}`);

const copyOf = (sourceId: string, from = DEFAULT_APPEARANCE) => createCustomTheme(from, sourceId, ID, copyName);
const themeIn = (p: AppearancePreferences, id = ID): Theme => p.customThemes.find((theme) => theme.id === id)!;
const tokensOf = (p: AppearancePreferences, mode: Mode) => deriveTokens(themeIn(p)[mode], mode);
const oklch = (value: string) => parseColor(value)!;

function expectColor(actual: string, hex: string) {
  expect(contrast(oklch(actual), oklch(hex))).toBeCloseTo(1, 2);
  expect(oklch(actual).c).toBeCloseTo(oklch(hex).c, 3);
}

function expectStored(p: AppearancePreferences) {
  expect(parseAppearance(JSON.stringify(p))).toEqual(p);
}

describe('createCustomTheme', () => {
  test('copies the source, names it and selects it', () => {
    const p = copyOf('grove');
    const { id: _, name, ...rest } = themeIn(p);
    const { id: __, name: ___, ...grove } = PRESETS.find((theme) => theme.id === 'grove')!;
    expect(name).toBe('Grove copy');
    expect(rest).toEqual(grove);
    expect(p.themeId).toBe(ID);
    expectStored(p);
  });

  test('a copy of Bizzi resolves to the same tokens in both modes', () => {
    const p = copyOf('bizzi');
    for (const mode of MODES) expect(tokensOf(p, mode)).toEqual(deriveTokens(PRESETS[0]![mode], mode));
    expectStored(p);
  });

  test('takes the first unused name', () => {
    let p = copyOf('grove');
    p = createCustomTheme(p, 'grove', 'custom-2', copyName);
    p = createCustomTheme(p, 'grove', 'custom-3', copyName);
    expect(p.customThemes.map((theme) => theme.name)).toEqual(['Grove copy', 'Grove copy 2', 'Grove copy 3']);
    p = createCustomTheme(deleteTheme(p, 'custom-2'), 'grove', 'custom-4', copyName);
    expect(themeIn(p, 'custom-4').name).toBe('Grove copy 2');
  });

  test('keeps the name of a long source within the limit and unique', () => {
    let p = renameTheme(copyOf('grove'), ID, 'x'.repeat(THEME_NAME_LENGTH));
    p = createCustomTheme(p, ID, 'custom-2', copyName);
    p = createCustomTheme(p, ID, 'custom-3', copyName);
    expect(themeIn(p, 'custom-2').name).toBe(`${'x'.repeat(THEME_NAME_LENGTH - 5)} copy`);
    expect(themeIn(p, 'custom-3').name).toBe(`${'x'.repeat(THEME_NAME_LENGTH - 7)} copy 2`);
  });

  test('copies the edits and pins of a custom theme without sharing them', () => {
    let p = setOverride(copyOf('grove'), ID, 'dark', 'card', '#112233');
    p = createCustomTheme(p, ID, 'custom-2', copyName);
    p = setOverride(p, 'custom-2', 'dark', 'card', '#445566');
    expect(themeIn(p).dark.overrides).toEqual({ card: '#112233' });
    expect(themeIn(p, 'custom-2').dark.pinned).toEqual(['card']);
    expectStored(p);
  });

  test('ignores an unknown source and an id in use', () => {
    expect(copyOf('missing')).toBe(DEFAULT_APPEARANCE);
    expect(createCustomTheme(DEFAULT_APPEARANCE, 'grove', 'bizzi', copyName)).toBe(DEFAULT_APPEARANCE);
    const p = copyOf('grove');
    expect(copyOf('clay', p)).toBe(p);
  });

  test('new ids are unique and never the id of a preset', () => {
    const ids = Array.from({ length: 20 }, newThemeId);
    expect(new Set(ids).size).toBe(20);
    for (const id of ids) expect(id).toMatch(/^custom-/);
    expect(PRESETS.some((theme) => theme.id.startsWith('custom-'))).toBe(false);
  });
});

describe('renameTheme', () => {
  test('trims and limits the name', () => {
    const p = copyOf('grove');
    expect(themeIn(renameTheme(p, ID, '  Night shift ')).name).toBe('Night shift');
    const long = renameTheme(p, ID, 'n'.repeat(60));
    expect(themeIn(long).name).toHaveLength(THEME_NAME_LENGTH);
    expect(THEME_NAME_LENGTH).toBe(40);
    expectStored(long);
  });

  test('does not cut a character in half', () => {
    expect(themeIn(renameTheme(copyOf('grove'), ID, '🌲'.repeat(50))).name).toBe('🌲'.repeat(40));
  });

  test('ignores an empty name', () => {
    const p = copyOf('grove');
    expect(renameTheme(p, ID, '   ')).toBe(p);
  });
});

// Tokens that move only when a key color crosses a contrast limit.
const SNAPPED = /^syntax-|primary-foreground$|^secondary/;

describe('setKeyColor', () => {
  test('changes one key of one mode', () => {
    const p = setKeyColor(copyOf('grove'), ID, 'dark', 'accent', '#ff8800');
    expect(themeIn(p).dark.key.accent).toBe('#ff8800');
    expect(themeIn(p).light).toEqual(themeIn(copyOf('grove')).light);
    expectStored(p);
  });

  test.each(MODES)('Accent on a copy of Bizzi reaches buttons, focus rings and the sidebar in %s', (mode) => {
    const before = tokensOf(copyOf('bizzi'), mode);
    const p = setKeyColor(copyOf('bizzi'), ID, mode, 'accent', '#2255cc');
    const tokens = tokensOf(p, mode);
    for (const token of ['primary', 'ring', 'chart-2', 'sidebar-primary', 'sidebar-ring'] as const)
      expectColor(tokens[token], '#2255cc');
    expect(contrast(oklch(tokens['primary-foreground']), oklch(tokens.primary))).toBeGreaterThan(4.5);
    expect(tokens.popover).toBe(before.popover);
    expect(oklch(tokens.secondary).h).toBeCloseTo((oklch('#2255cc').h + 150) % 360, 0);
    expect(tokens.accent).toBe(before.accent);
    expectStored(p);
  });

  test.each(MODES)('Background on a copy of Bizzi reaches popovers in %s', (mode) => {
    const tokens = tokensOf(setKeyColor(copyOf('bizzi'), ID, mode, 'background', '#203040'), mode);
    expectColor(tokens.background, '#203040');
    if (mode === 'dark') expect(tokens.popover).toBe(tokens.card);
    expect(themeIn(setKeyColor(copyOf('bizzi'), ID, mode, 'background', '#203040'))[mode].overrides!.popover).toBeUndefined();
  });

  test('keeps pinned overrides, even with the old value of the key', () => {
    let p = copyOf('bizzi');
    p = setOverride(p, ID, 'dark', 'ring', themeIn(p).dark.key.accent);
    p = setOverride(p, ID, 'dark', 'primary', '#123456');
    p = setKeyColor(p, ID, 'dark', 'accent', '#2255cc');
    const tokens = tokensOf(p, 'dark');
    expectColor(tokens.primary, '#123456');
    expect(tokens.ring).toBe('oklch(0.7214 0.1337 49.9802)');
    expectColor(tokens['sidebar-primary'], '#2255cc');
    expectStored(p);
  });

  test('the list of derived tokens is what deriveTokens does', () => {
    const { key } = PRESETS.find((theme) => theme.id === 'grove')!.dark;
    const before = deriveTokens({ key }, 'dark');
    for (const name of KEY_COLORS) {
      // Two values, as a small change can leave a mixed or snapped token where it was.
      const changed = ['#808080', '#c05070'].flatMap((value) => {
        const after = deriveTokens({ key: { ...key, [name]: value } }, 'dark');
        return TOKENS.filter((token) => after[token] !== before[token]);
      });
      expect([name, changed.filter((token) => !(KEY_TOKENS[name] as readonly Token[]).includes(token))]).toEqual([name, []]);
      const missed = KEY_TOKENS[name].filter((token) => !changed.includes(token) && !SNAPPED.test(token));
      expect([name, missed]).toEqual([name, []]);
    }
  });

  test('the same color in another notation changes nothing', () => {
    const p = setKeyColor(copyOf('bizzi'), ID, 'light', 'background', '#ffffff');
    expect(p.customThemes).toEqual(copyOf('bizzi').customThemes);
  });
});

describe('editKeyColor', () => {
  type Step = [key: keyof KeyColors, value: string];
  const drag = (from: AppearancePreferences, ...steps: Step[]) => {
    let p = from;
    let edit: KeyColorEdit | null = null;
    for (const [key, value] of steps) ({ preferences: p, edit } = editKeyColor(p, ID, 'light', key, value, edit));
    return { p, edit };
  };
  const bizzi = copyOf('bizzi');

  test('a drag ends the same whichever colors it went through', () => {
    const direct = drag(bizzi, ['surface', '#f6f6f6']).p;
    // White is also the value of overrides that have nothing to do with Surface.
    const through = drag(bizzi, ['surface', '#ffffff'], ['surface', '#f6f6f6']).p;
    expect(through).toEqual(direct);
    expect(themeIn(through).light.overrides!['sidebar-accent']).toBe('oklch(1 0 0)');
    expectStored(through);
  });

  test('dragging back to where it began restores the theme', () => {
    const start = themeIn(bizzi).light.key.surface;
    expect(drag(bizzi, ['surface', '#ffffff'], ['surface', start]).p).toEqual(bizzi);
  });

  test('keeps what changed between two edits of the same color', () => {
    const first = drag(bizzi, ['surface', '#ffffff']);
    const pinned = setOverride(first.p, ID, 'light', 'popover', '#123456');
    const { preferences } = editKeyColor(pinned, ID, 'light', 'surface', '#f6f6f6', first.edit);
    expect(themeIn(preferences).light.overrides!.popover).toBe('#123456');
    expect(themeIn(preferences).light.pinned).toEqual(['popover']);
  });

  test('another key or mode begins an edit of its own', () => {
    const { p } = drag(bizzi, ['surface', '#ffffff'], ['accent', '#2255cc']);
    expect(p).toEqual(setKeyColor(setKeyColor(bizzi, ID, 'light', 'surface', '#ffffff'), ID, 'light', 'accent', '#2255cc'));
    const first = drag(bizzi, ['surface', '#ffffff']);
    const dark = editKeyColor(first.p, ID, 'dark', 'surface', '#101010', first.edit).preferences;
    expect(themeIn(dark).light).toEqual(themeIn(first.p).light);
    expect(themeIn(dark).dark.key.surface).toBe('#101010');
  });

  test('two keys that share a value stay independent', () => {
    const { p: shared } = drag(bizzi, ['surface', '#ffffff']);
    const surfaceMoved = setKeyColor(shared, ID, 'light', 'surface', '#e0e8f0');
    expect(tokensOf(surfaceMoved, 'light').background).toBe('oklch(1 0 0)');
    expectColor(tokensOf(surfaceMoved, 'light').card, '#e0e8f0');
    const backgroundMoved = setKeyColor(shared, ID, 'light', 'background', '#e0e8f0');
    expectColor(tokensOf(backgroundMoved, 'light').background, '#e0e8f0');
    for (const token of ['card', 'popover', 'sidebar'] as const) expectColor(tokensOf(backgroundMoved, 'light')[token], '#ffffff');
  });

  test('ignores invalid colors and presets, and keeps the edit', () => {
    const { p, edit } = drag(bizzi, ['surface', '#ffffff']);
    expect(editKeyColor(p, ID, 'light', 'surface', '#ff', edit)).toEqual({ preferences: p, edit });
    expect(editKeyColor(p, 'grove', 'light', 'surface', '#ffffff', null).preferences).toBe(p);
  });
});

describe('setOverride', () => {
  test('pins a color, and null derives it again', () => {
    const p = setOverride(copyOf('bizzi'), ID, 'dark', 'secondary', '#445566');
    expect(themeIn(p).dark.pinned).toEqual(['secondary']);
    expectColor(tokensOf(p, 'dark').secondary, '#445566');
    const reset = setOverride(p, ID, 'dark', 'secondary', null);
    expect(themeIn(reset).dark.pinned).toBeUndefined();
    expect(themeIn(reset).dark.overrides!.secondary).toBeUndefined();
    expect(tokensOf(reset, 'dark').secondary).toBe(deriveTokens({ key: PRESETS[0]!.dark.key }, 'dark').secondary);
    expectStored(p);
    expectStored(reset);
  });

  test('takes status colors, and leaves nothing behind once all are reset', () => {
    let p = setOverride(copyOf('grove'), ID, 'light', 'success', '#00aa55');
    p = setOverride(p, ID, 'light', 'card', '#ffffff');
    expect(themeIn(p).light.pinned).toEqual(['card', 'success']);
    expectStored(p);
    p = setOverride(setOverride(p, ID, 'light', 'success', null), ID, 'light', 'card', null);
    expect(themeIn(p)).toEqual(themeIn(copyOf('grove')));
  });
});

describe('what cannot be edited', () => {
  const p = copyOf('grove');
  const edits: [string, (id: string) => AppearancePreferences][] = [
    ['rename', (id) => renameTheme(p, id, 'Mine')],
    ['key color', (id) => setKeyColor(p, id, 'dark', 'accent', '#ff0000')],
    ['override', (id) => setOverride(p, id, 'dark', 'card', '#ff0000')],
    ['delete', (id) => deleteTheme(p, id)],
  ];

  test.each(edits)('%s leaves presets and unknown ids alone', (_name, edit) => {
    const presets = JSON.stringify(PRESETS);
    expect(edit('grove')).toBe(p);
    expect(edit('missing')).toBe(p);
    edit(ID);
    expect(JSON.stringify(PRESETS)).toBe(presets);
  });

  test.each(['', 'red', '#12', '#12345', 'oklch(2 0 0)', 'url(x)'])('the invalid color %p is ignored', (value) => {
    expect(setKeyColor(p, ID, 'dark', 'accent', value)).toBe(p);
    expect(setOverride(p, ID, 'dark', 'card', value)).toBe(p);
  });
});

describe('deleteTheme', () => {
  test('goes back to Bizzi when the theme was selected', () => {
    const p = deleteTheme(copyOf('grove'), ID);
    expect(p).toEqual(DEFAULT_APPEARANCE);
  });

  test('keeps the selection otherwise', () => {
    const p = deleteTheme({ ...copyOf('grove'), themeId: 'clay' }, ID);
    expect(p.themeId).toBe('clay');
    expect(p.customThemes).toEqual([]);
  });
});

describe('contrastWarnings', () => {
  const edited = (mode: Mode, colors: Partial<KeyColors>) =>
    themeIn(
      Object.entries(colors).reduce(
        (p, [key, value]) => setKeyColor(p, ID, mode, key as keyof KeyColors, value!),
        copyOf('grove')
      )
    );
  const pairs = (theme: Theme, mode: Mode) => contrastWarnings(theme, mode).map(({ pair }) => pair);

  test('no preset has any', () => {
    for (const theme of PRESETS) for (const mode of MODES) expect([theme.name, mode, contrastWarnings(theme, mode)]).toEqual([theme.name, mode, []]);
  });

  test('gray text on gray is reported with its ratio', () => {
    const [warning] = contrastWarnings(edited('dark', { background: '#888888', text: '#777777' }), 'dark');
    expect(warning).toEqual({ pair: 'textOnBackground', ratio: 1.2, required: 4.5 });
  });

  test('covers muted text, the accent and button text, only in the mode that has the problem', () => {
    const theme = edited('light', { mutedText: '#c8c8c8', accent: '#e0d060' });
    expect(pairs(theme, 'light')).toEqual(['mutedOnBackground', 'mutedOnSurface', 'accentOnBackground', 'accentOnSurface']);
    expect(pairs(theme, 'dark')).toEqual([]);
    const pinned = themeIn(setOverride(copyOf('grove'), ID, 'dark', 'primary-foreground', '#88cc88'));
    expect(pairs(pinned, 'dark')).toEqual(['buttonOnAccent']);
  });

  test('covers the secondary color of icons', () => {
    const theme = themeIn(setOverride(copyOf('grove'), ID, 'dark', 'secondary', '#334433'));
    expect(pairs(theme, 'dark')).toEqual(['secondaryOnBackground', 'secondaryOnSurface']);
  });

  test('says nothing about colors the app does not draw', () => {
    const theme = themeIn(setOverride(copyOf('grove'), ID, 'dark', 'sidebar-primary', '#223322'));
    expect(pairs(theme, 'dark')).toEqual([]);
  });

  test('measures panels as they are drawn, not only the Surface key', () => {
    const theme = themeIn(setOverride(copyOf('grove'), ID, 'dark', 'popover', '#e0e0e0'));
    expect(pairs(theme, 'dark')).toEqual(['textOnSurface', 'mutedOnSurface', 'accentOnSurface', 'secondaryOnSurface']);
  });

  test('groups SQL colors into one warning with the worst ratio', () => {
    const theme = themeIn(
      setOverride(setOverride(copyOf('grove'), ID, 'dark', 'syntax-string', '#555555'), ID, 'dark', 'syntax-type', '#333333')
    );
    const warnings = contrastWarnings(theme, 'dark');
    expect(warnings.map(({ pair }) => pair)).toEqual(['sqlOnBackground']);
    expect(warnings[0]!.ratio).toBeLessThan(1.6);
  });

  test('reports derived SQL colors that could not reach the target', () => {
    expect(pairs(edited('dark', { background: '#777777', text: '#000000' }), 'dark')).toContain('sqlOnBackground');
  });

  test('never shows a ratio that reads as enough', () => {
    for (let gray = 0x60; gray < 0xa0; gray++) {
      const hex = `#${gray.toString(16).repeat(3)}`;
      for (const { ratio, required } of contrastWarnings(edited('light', { mutedText: hex }), 'light'))
        expect(ratio).toBeLessThan(required);
    }
  });
});

describe('Advanced', () => {
  const listed: ColorName[] = ADVANCED_GROUPS.flatMap(({ colors }) => [...colors]);
  const keys: string[] = ['background', 'foreground', 'muted-foreground', 'border', 'primary'];

  test('lists every color once, except the key colors and what the app never draws', () => {
    const left = [...TOKENS, ...STATUS].filter((name) => !keys.includes(name) && !(UNDRAWN_TOKENS as readonly string[]).includes(name));
    expect([...listed].sort()).toEqual(left.sort());
    expect(ADVANCED_GROUPS.map(({ id }) => id)).toEqual(['surfaces', 'text', 'controls', 'status', 'sql']);
  });

  describe('against the source', () => {
    const SRC = join(import.meta.dir, '..', '..');
    // The Themes screen draws colors to preview them, which is no use to the rest of the app.
    const SKIPPED = /\.test(ing)?\.tsx?$|^lib\/appearance\/|^locales\/|^components\/Settings\/themes\//;
    const code = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
      .map((file) => file.replaceAll('\\', '/'))
      .filter((file) => /\.tsx?$/.test(file) && !SKIPPED.test(file))
      .map((file) => readFileSync(join(SRC, file), 'utf8'));
    // Without the lines that only declare a color or name it for Tailwind.
    const css = indexCss.replace(/^\s*--[\w-]+:[^;]*;/gm, '');
    const source = [...code, css].join('\n').replace(/\/\*[\s\S]*?\*\/|(?<=^|\s)\/\/.*$/gm, '');
    const UTILITY =
      /^(?:bg|text|border(?:-[trblxyse])?|ring(?:-offset)?|outline|divide|fill|stroke|from|via|to|shadow|caret|accent|placeholder|decoration)-(.+)$/;
    const drawn = new Set([
      ...[...source.matchAll(/var\(--(?:color-)?([\w-]+)\)/g)].map(([, name]) => name),
      ...[...new Set(source.match(/[\w-]+/g))].map((word) => word.match(UTILITY)?.[1]),
    ]);
    const isDrawn = (token: string) => drawn.has(token);

    test('every token it lists is drawn', () => {
      expect(listed.filter((name) => (TOKENS as readonly string[]).includes(name) && !isDrawn(name))).toEqual([]);
    });

    test('every status it lists is drawn', () => {
      expect(STATUS.filter((status) => !STATUS_FAMILIES[status].some((family) => source.includes(`-${family}-`)))).toEqual([]);
    });

    test('nothing draws a token it leaves out', () => {
      expect(UNDRAWN_TOKENS.filter(isDrawn)).toEqual([]);
    });
  });

  test('stored overrides of the colors it leaves out still load and apply', () => {
    for (const token of UNDRAWN_TOKENS) {
      const p = parseAppearance(JSON.stringify(setOverride(copyOf('grove'), ID, 'dark', token, '#123456')));
      expectColor(tokensOf(p, 'dark')[token], '#123456');
    }
  });
});
