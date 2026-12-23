import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { contrast, parseColor } from './color';
import { deriveTokens, STATUS, statusVars, TOKENS, type ThemePalette } from './theme';

const css = readFileSync(new URL('../../index.css', import.meta.url), 'utf8');

const palette: ThemePalette = {
  key: {
    background: 'oklch(0.2 0 0)',
    surface: 'oklch(0.25 0 0)',
    text: 'oklch(0.9 0 0)',
    mutedText: 'oklch(0.7 0 0)',
    border: 'oklch(0.35 0 0)',
    accent: 'oklch(0.75 0.1 200)',
  },
};

describe('TOKENS', () => {
  test.each([':root', '.dark'])('covers every color variable in %s', (selector) => {
    const block = css.match(new RegExp(`${selector.replace('.', '\\.')}\\s*\\{([^}]*)\\}`))![1]!;
    const colors = [...block.matchAll(/--([\w-]+):\s*(?:oklch\(|#|hsl\(|rgb\()/g)]
      .map((match) => match[1]!)
      .filter((name) => !name.startsWith('shadow'));
    expect([...TOKENS].sort()).toEqual(colors.sort());
  });
});

describe('deriveTokens', () => {
  test('maps key colors onto tokens', () => {
    const tokens = deriveTokens(palette, 'dark');
    expect(tokens.card).toBe(palette.key.surface);
    expect(tokens['popover-foreground']).toBe(palette.key.text);
    expect(tokens.ring).toBe(palette.key.accent);
    expect(tokens['chart-4']).toBe(palette.key.mutedText);
    expect(tokens['sidebar-border']).toBe(palette.key.border);
    expect(tokens['primary-foreground']).toBe('oklch(0.16 0 0)');
    expect(parseColor(tokens.muted)!.l).toBeCloseTo(0.249, 3);
    expect(parseColor(tokens.accent)!.l).toBeCloseTo(0.284, 3);
  });

  test('gives a gray accent distinct, colored series', () => {
    const tokens = deriveTokens({ key: { ...palette.key, accent: 'oklch(0.78 0 0)' } }, 'dark');
    const series = [tokens['chart-1'], tokens['chart-3'], tokens['chart-5']].map((value) => parseColor(value)!);
    expect(series.map((color) => color.h)).toEqual([150, 40, 210]);
    expect(series.map((color) => color.c)).toEqual([0.08, 0.08, 0.08]);
    expect(series.map((color) => color.l)).toEqual([0.72, 0.72, 0.72]);
  });

  test('keeps syntax colors readable on an unusual background', () => {
    const tokens = deriveTokens({ key: { ...palette.key, background: 'oklch(0.45 0 0)' } }, 'dark');
    const ratio = contrast(parseColor(tokens['syntax-comment'])!, parseColor('oklch(0.45 0 0)')!);
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });

  test('an override wins over the derived value', () => {
    const tokens = deriveTokens({ ...palette, overrides: { card: 'oklch(0.5 0.1 30)' } }, 'dark');
    expect(tokens.card).toBe('oklch(0.5 0.1 30)');
    expect(tokens.popover).toBe(palette.key.surface);
  });

  test('ignores an override that is not a color', () => {
    const tokens = deriveTokens({ ...palette, overrides: { card: 'red; } body {' } }, 'dark');
    expect(tokens.card).toBe(palette.key.surface);
  });
});

describe('statusVars', () => {
  test('writes nothing until overridden', () => {
    expect(statusVars(palette, 'dark')).toEqual({});
  });

  test('overriding danger writes the rose and red families', () => {
    const vars = statusVars({ ...palette, overrides: { danger: 'oklch(0.6 0.2 20)' } }, 'dark');
    const expected = ['rose', 'red'].flatMap((family) =>
      [200, 300, 400, 500, 600, 950].map((shade) => `--color-${family}-${shade}`)
    );
    expect(Object.keys(vars).sort()).toEqual(expected.sort());
    expect(vars['--color-rose-200']).toBe('oklch(0.9 0.09 20)');
    expect(vars['--color-red-950']).toBe('oklch(0.24 0.07 20)');
  });

  test('uses the light ramp in light mode', () => {
    const vars = statusVars({ ...palette, overrides: { success: 'oklch(0.6 0.1 160)' } }, 'light');
    expect(vars['--color-emerald-200']).toBe('oklch(0.38 0.08 160)');
    expect(vars['--color-emerald-950']).toBe('oklch(0.985 0.015 160)');
  });

  test('covers every status', () => {
    const overrides = Object.fromEntries(STATUS.map((status) => [status, 'oklch(0.6 0.1 90)']));
    expect(Object.keys(statusVars({ ...palette, overrides }, 'dark'))).toHaveLength(8 * 6);
  });
});
