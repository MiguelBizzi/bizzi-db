import { describe, expect, test } from 'bun:test';
import { componentSources } from '../componentSources.testing';
import { cssBlock, cssVariables, indexCss } from '../indexCss.testing';
import { contrast, parseColor } from './color';
import { PRESETS } from './presets';
import { statusVars, type Status } from './theme';

const FAMILIES: [family: string, status: Status, hue: number, chroma: number][] = [
  ['amber', 'warning', 75, 0.12],
  ['emerald', 'success', 160, 0.12],
  ['rose', 'danger', 16, 0.18],
  ['red', 'danger', 25, 0.18],
  ['sky', 'info', 240, 0.12],
  ['blue', 'info', 255, 0.15],
  ['purple', 'special', 303, 0.18],
  ['indigo', 'special', 277, 0.16],
];

const light = cssVariables(':root:not(.dark)');

describe('light status colors', () => {
  test('are the light ramp of each family', () => {
    const expected = FAMILIES.flatMap(([family, status, hue, chroma]) => {
      const palette = { key: PRESETS[0]!.light.key, overrides: { [status]: `oklch(0.6 ${chroma} ${hue})` } };
      return Object.entries(statusVars(palette, 'light'))
        .filter(([name]) => name.startsWith(`--color-${family}-`))
        .map(([name, value]) => [name.slice(2), value]);
    });
    expect(light).toEqual(Object.fromEntries(expected));
  });

  test.each(PRESETS.map((theme) => [theme.name, theme] as const))('are readable on %s surfaces', (_name, theme) => {
    const surface = parseColor(theme.light.key.surface)!;
    for (const [family] of FAMILIES) {
      for (const shade of [200, 300, 400]) {
        const ratio = contrast(parseColor(light[`color-${family}-${shade}`]!)!, surface);
        expect(`${family}-${shade} ${ratio >= 4.5 ? 'ok' : ratio.toFixed(2)}`).toBe(`${family}-${shade} ok`);
      }
    }
  });
});

describe('status classes in components', () => {
  const PALETTE =
    'red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone';

  function offenders(pattern: string, allowed: (match: RegExpMatchArray) => boolean = () => false): string[] {
    return componentSources().flatMap(({ file, source }) =>
      [...source.matchAll(new RegExp(pattern, 'g'))].filter((match) => !allowed(match)).map(([name]) => `${file} ${name}`)
    );
  }

  test('use only shades that light mode replaces', () => {
    expect(offenders(`\\b(?:${PALETTE})-\\d{2,3}\\b`, ([shade]) => `color-${shade}` in light)).toEqual([]);
  });

  test('have no dark: twin', () => {
    expect(offenders(`\\bdark:[\\w:-]*-(?:${PALETTE})-\\d{2,3}\\b`)).toEqual([]);
  });
});

test('native controls follow the mode', () => {
  expect(cssBlock(':root')).toContain('color-scheme: light;');
  expect(cssBlock('.dark')).toContain('color-scheme: dark;');
});

test('the pending changes ring takes its colors from the theme', () => {
  const ring = cssBlock('.pending-changes-ring');
  expect(ring).toContain('var(--primary) 16%');
  expect(ring).toContain('var(--chart-3) 28%');
  expect(ring).not.toContain('oklch(');
});

test('transitions are off while the theme switches', () => {
  expect(indexCss).toMatch(/\[data-theme-switching\] \*::after\s*\{\s*transition: none !important;/);
});
