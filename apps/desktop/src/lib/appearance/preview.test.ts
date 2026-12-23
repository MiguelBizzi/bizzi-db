import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { cssVariables } from '../indexCss.testing';
import { parseColor } from './color';
import { fontStack } from './fonts';
import { PRESETS } from './presets';
import { previewVars, statusColor } from './preview';
import { STATUS, TOKENS, type Mode, type Theme } from './theme';

const MODES: Mode[] = ['light', 'dark'];
const preset = (id: string) => PRESETS.find((theme) => theme.id === id)!;
const FAMILIES = ['amber', 'emerald', 'rose', 'red', 'sky', 'blue', 'purple', 'indigo'];
const STATUS_NAMES = FAMILIES.flatMap((family) =>
  [200, 300, 400, 500, 600, 950].map((shade) => `--color-${family}-${shade}`)
);

const tailwindCss = readFileSync(Bun.resolveSync('tailwindcss/theme.css', import.meta.dir), 'utf8');
const tailwind = (name: string) => tailwindCss.match(new RegExp(`${name}: ([^;]+);`))![1]!;

describe('previewVars', () => {
  test.each(MODES)('writes out every Bizzi token in %s, whatever mode the page is in', (mode) => {
    const vars = previewVars(preset('bizzi'), mode);
    const css = cssVariables(mode === 'light' ? ':root' : '.dark');
    for (const token of TOKENS) expect([token, parseColor(vars[`--${token}`]!)]).toEqual([token, parseColor(css[token]!)]);
  });

  test('a light preview carries the light status ramp', () => {
    const vars = previewVars(preset('grove'), 'light');
    const css = cssVariables(':root:not(.dark)');
    for (const name of STATUS_NAMES) expect([name, vars[name]]).toEqual([name, css[name.slice(2)]!]);
  });

  test("a dark preview carries Tailwind's own status colors", () => {
    const vars = previewVars(preset('grove'), 'dark');
    for (const name of STATUS_NAMES) expect([name, vars[name]]).toEqual([name, tailwind(name)]);
  });

  test('a status color of the theme wins over the default ramp', () => {
    const grove = preset('grove');
    const theme: Theme = { ...grove, dark: { ...grove.dark, overrides: { success: 'oklch(0.6 0.1 200)' } } };
    const vars = previewVars(theme, 'dark');
    expect(vars['--color-emerald-400']).toBe('oklch(0.77 0.1 200)');
    expect(vars['--color-amber-400']).toBe(tailwind('--color-amber-400'));
  });

  test('both modes set the same variables, so neither leaks in from the page', () => {
    for (const theme of PRESETS) {
      expect(Object.keys(previewVars(theme, 'light')).sort()).toEqual(Object.keys(previewVars(theme, 'dark')).sort());
    }
  });

  test("uses the theme's fonts, with labels in the role it asks for", () => {
    const bizzi = previewVars(preset('bizzi'), 'dark');
    expect(bizzi['--font-sans']).toBe(fontStack('geist-mono', 'ui'));
    expect(bizzi['--font-mono']).toBe(fontStack('jetbrains-mono', 'code'));
    expect(bizzi['--font-label']).toBe(bizzi['--font-mono']!);
    const clay = previewVars(preset('clay'), 'light');
    expect(clay['--font-sans']).toBe(fontStack('ibm-plex-sans', 'ui'));
    expect(clay['--font-label']).toBe(clay['--font-sans']!);
  });

  test('leaves the text sizes to the page', () => {
    const vars = previewVars(preset('cobalt'), 'dark');
    expect(vars['--ui-scale']).toBeUndefined();
    expect(vars['--text-data']).toBeUndefined();
  });
});

describe('statusColor', () => {
  test('without an override, is the shade the app draws, in a form parseColor reads', () => {
    const { light, dark } = preset('grove');
    expect(statusColor(light, 'light', 'success')).toBe(cssVariables(':root:not(.dark)')['color-emerald-400']!);
    expect(tailwind('--color-emerald-400')).toBe('oklch(76.5% 0.177 163.223)');
    expect(parseColor(statusColor(dark, 'dark', 'success'))).toEqual({ l: 0.765, c: 0.177, h: 163.223 });
    for (const mode of MODES) for (const status of STATUS) expect(parseColor(statusColor(preset('grove')[mode], mode, status))).not.toBeNull();
  });

  test('with one, is the color that was chosen', () => {
    const palette = { ...preset('grove').dark, overrides: { warning: '#ffaa00' } };
    expect(statusColor(palette, 'dark', 'warning')).toBe('#ffaa00');
  });
});

test('the miniature uses no class that looks at the mode of the page or at the data size', () => {
  const source = readFileSync(new URL('../../components/Settings/themes/ThemePreview.tsx', import.meta.url), 'utf8');
  expect(source).not.toMatch(/\bdark:|text-data/);
});
