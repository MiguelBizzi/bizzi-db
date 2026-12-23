import { describe, expect, test } from 'bun:test';
import { cssVariables } from '../indexCss.testing';
import { contrast, parseColor, type Oklch } from './color';
import { DEFAULT_APPEARANCE, resolveAppearance } from './preferences';
import { DEFAULT_THEME_ID, PRESETS } from './presets';
import { deriveTokens, searchMatchContrast, searchMatchVars, statusVars, TOKENS, type Mode, type Theme, type Token } from './theme';

const MODES: Mode[] = ['light', 'dark'];

function preset(id: string): Theme {
  return PRESETS.find((theme) => theme.id === id)!;
}

function cssTokens(mode: Mode): Record<string, Oklch> {
  const declared = cssVariables(mode === 'light' ? ':root' : '.dark');
  return Object.fromEntries(TOKENS.map((token) => [token, parseColor(declared[token]!)!]));
}

test('lists the seven themes, default first', () => {
  expect(PRESETS.map((theme) => theme.name)).toEqual([
    'Bizzi',
    'Graphite',
    'Contrast',
    'Clay',
    'Cobalt',
    'Grove',
    'Harbor',
  ]);
  expect(PRESETS[0]!.id).toBe(DEFAULT_THEME_ID);
  expect(new Set(PRESETS.map((theme) => theme.id)).size).toBe(PRESETS.length);
});

test('only Bizzi draws labels in the code font', () => {
  for (const theme of PRESETS) expect(theme.fonts.label).toBe(theme.id === 'bizzi' ? 'mono' : 'sans');
});

test('the Bizzi copy matches index.css in both modes', () => {
  for (const mode of MODES) {
    const derived = deriveTokens(preset('bizzi')[mode], mode);
    const parsed = Object.fromEntries(TOKENS.map((token) => [token, parseColor(derived[token])]));
    expect(parsed).toEqual(cssTokens(mode));
  }
});

test('Bizzi overrides only what differs from the derived value', () => {
  for (const mode of MODES) {
    const { key, overrides = {} } = preset('bizzi')[mode];
    const derived = deriveTokens({ key }, mode);
    for (const [token, value] of Object.entries(overrides)) {
      // Follows the overridden `secondary`, and only happens to match what the derived one would get.
      if (token === 'secondary-foreground') continue;
      expect(`${token} ${parseColor(value!)!.l} ${parseColor(value!)!.c} ${parseColor(value!)!.h}`).not.toBe(
        `${token} ${parseColor(derived[token as Token])!.l} ${parseColor(derived[token as Token])!.c} ${parseColor(derived[token as Token])!.h}`
      );
    }
  }
});

test('status colors write nothing until overridden', () => {
  expect(statusVars(preset('grove').dark, 'dark')).toEqual({});
});

const cases = PRESETS.flatMap((theme) => MODES.map((mode) => [theme.name, mode, theme[mode]] as const));

describe.each(cases)('%s %s', (_name, mode, palette) => {
  const tokens = deriveTokens(palette, mode);
  const color = (token: Token) => parseColor(tokens[token])!;
  const background = parseColor(palette.key.background)!;
  const surface = parseColor(palette.key.surface)!;

  function expectRatio(label: string, a: Oklch, b: Oklch, min: number) {
    const ratio = contrast(a, b);
    expect(`${label} ${ratio >= min ? 'ok' : ratio.toFixed(2)}`).toBe(`${label} ok`);
  }

  test('text reaches 7:1', () => {
    expectRatio('text', parseColor(palette.key.text)!, background, 7);
  });

  test('muted, accent, secondary and destructive text reach 4.5:1 on background and surface', () => {
    for (const token of ['muted-foreground', 'primary', 'secondary', 'destructive'] as const) {
      expectRatio(`${token} on background`, color(token), background, 4.5);
      expectRatio(`${token} on surface`, color(token), surface, 4.5);
    }
  });

  test('syntax colors reach 4.5:1 on the editor background', () => {
    for (const token of TOKENS.filter((name) => name.startsWith('syntax-')))
      expectRatio(token, color(token), background, 4.5);
  });

  test('filled controls keep their labels readable', () => {
    expectRatio('primary-foreground', color('primary-foreground'), color('primary'), 4.5);
    expectRatio('secondary-foreground', color('secondary-foreground'), color('secondary'), 4.5);
    expectRatio('accent-foreground', color('accent-foreground'), color('accent'), 4.5);
  });

  test('any status hue produces a readable ramp', () => {
    for (let hue = 0; hue < 360; hue += 45) {
      const vars = statusVars({ ...palette, overrides: { warning: `oklch(0.6 0.13 ${hue})` } }, mode);
      const shade = (step: number) => parseColor(vars[`--color-amber-${step}`]!)!;
      for (const step of [200, 300, 400]) {
        expectRatio(`${hue} ${step} on background`, shade(step), background, 4.5);
        expectRatio(`${hue} ${step} on surface`, shade(step), surface, 4.5);
      }
      expectRatio(`${hue} 950 on 400`, shade(950), shade(400), 4.5);
    }
  });
});

describe('selected search match', () => {
  test('Bizzi dark keeps the tint and the syntax colors', () => {
    const css = cssVariables('.dark');
    expect(css['search-match']).toBe('color-mix(in oklch, var(--primary) 45%, transparent)');
    expect(css['search-match-text']).toBe('currentcolor');
    expect(resolveAppearance(DEFAULT_APPEARANCE, 'dark').vars).toEqual({});
  });

  test('light mode is a filled control', () => {
    const css = cssVariables(':root');
    expect(css['search-match']).toBe('var(--primary)');
    expect(css['search-match-text']).toBe('var(--primary-foreground)');
    for (const theme of PRESETS) expect(searchMatchVars(theme.light, 'light')).toEqual({});
  });

  test.each(PRESETS.filter(({ id }) => id !== DEFAULT_THEME_ID).map((theme) => [theme.name, theme] as const))(
    '%s dark keeps the tint only where every syntax color stays readable on it',
    (_name, theme) => {
      const filled = { '--search-match': 'var(--primary)', '--search-match-text': 'var(--primary-foreground)' };
      expect(searchMatchVars(theme.dark, 'dark')).toEqual(searchMatchContrast(theme.dark, 'dark') >= 4.5 ? {} : filled);
    }
  );

  test('a theme whose accent stays dark keeps the tint', () => {
    const { key } = preset('contrast').dark;
    const palette = { key: { ...key, accent: 'oklch(0.2 0 0)' } };
    expect(searchMatchVars(palette, 'dark')).toEqual({});
  });

  test('resolveAppearance writes it for a theme that needs it', () => {
    const { vars } = resolveAppearance({ ...DEFAULT_APPEARANCE, themeId: 'contrast' }, 'dark');
    expect(vars['--search-match']).toBe('var(--primary)');
  });
});
