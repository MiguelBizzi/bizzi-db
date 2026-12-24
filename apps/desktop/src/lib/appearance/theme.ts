import { composite, contrast, formatOklch, mix, parseColor, readable, type Oklch } from './color';

export type Mode = 'light' | 'dark';

export const KEY_COLORS = ['background', 'surface', 'text', 'mutedText', 'border', 'accent'] as const;
export type KeyColors = Record<(typeof KEY_COLORS)[number], string>;

export const STATUS = ['success', 'warning', 'danger', 'info', 'special'] as const;
export type Status = (typeof STATUS)[number];

export const TOKENS = [
  'background',
  'foreground',
  'card',
  'card-foreground',
  'popover',
  'popover-foreground',
  'primary',
  'primary-foreground',
  'secondary',
  'secondary-foreground',
  'muted',
  'muted-foreground',
  'accent',
  'accent-foreground',
  'destructive',
  'destructive-foreground',
  'border',
  'input',
  'ring',
  'chart-1',
  'chart-2',
  'chart-3',
  'chart-4',
  'chart-5',
  'sidebar',
  'sidebar-foreground',
  'sidebar-primary',
  'sidebar-primary-foreground',
  'sidebar-accent',
  'sidebar-accent-foreground',
  'sidebar-border',
  'sidebar-ring',
  'syntax-keyword',
  'syntax-string',
  'syntax-constant',
  'syntax-function',
  'syntax-type',
  'syntax-operator',
  'syntax-punctuation',
  'syntax-comment',
] as const;
export type Token = (typeof TOKENS)[number];

export interface ThemePalette {
  key: KeyColors;
  overrides?: Partial<Record<Token | Status, string>>;
  // Overrides set by hand, which editing a key color must not clear.
  pinned?: (Token | Status)[];
}

export interface ThemeFonts {
  sans: string;
  mono: string;
  label: 'sans' | 'mono';
}

export interface Theme {
  id: string;
  name: string;
  light: ThemePalette;
  dark: ThemePalette;
  fonts: ThemeFonts;
}

type SyntaxToken = Extract<Token, `syntax-${string}`>;

// The values index.css declares; a preset test keeps the two equal.
const SYNTAX: Record<Mode, Record<SyntaxToken, Oklch>> = {
  light: {
    'syntax-keyword': { l: 0.52, c: 0.14, h: 48 },
    'syntax-string': { l: 0.48, c: 0.12, h: 150 },
    'syntax-constant': { l: 0.5, c: 0.12, h: 75 },
    'syntax-function': { l: 0.48, c: 0.12, h: 245 },
    'syntax-type': { l: 0.47, c: 0.07, h: 195 },
    'syntax-operator': { l: 0.45, c: 0.03, h: 260 },
    'syntax-punctuation': { l: 0.5, c: 0.01, h: 260 },
    'syntax-comment': { l: 0.52, c: 0.02, h: 260 },
  },
  dark: {
    'syntax-keyword': { l: 0.76, c: 0.13, h: 52 },
    'syntax-string': { l: 0.78, c: 0.12, h: 150 },
    'syntax-constant': { l: 0.82, c: 0.11, h: 85 },
    'syntax-function': { l: 0.78, c: 0.1, h: 235 },
    'syntax-type': { l: 0.78, c: 0.08, h: 195 },
    'syntax-operator': { l: 0.74, c: 0.03, h: 260 },
    'syntax-punctuation': { l: 0.68, c: 0.01, h: 260 },
    'syntax-comment': { l: 0.64, c: 0.02, h: 260 },
  },
};

const DESTRUCTIVE: Record<Mode, { fill: Oklch; text: Oklch }> = {
  light: { fill: { l: 0.53, c: 0.2, h: 25 }, text: { l: 0.985, c: 0, h: 0 } },
  dark: { fill: { l: 0.7, c: 0.18, h: 25 }, text: { l: 0.16, c: 0, h: 0 } },
};

const LIGHT_TEXT: Oklch = { l: 1, c: 0, h: 0 };
const DARK_TEXT: Oklch = { l: 0.16, c: 0, h: 0 };

const textOn = (fill: Oklch): Oklch =>
  contrast(LIGHT_TEXT, fill) >= contrast(DARK_TEXT, fill) ? LIGHT_TEXT : DARK_TEXT;

export function deriveTokens(palette: ThemePalette, mode: Mode): Record<Token, string> {
  const key = (name: keyof KeyColors) => parseColor(palette.key[name])!;
  const background = key('background');
  const surface = key('surface');
  const text = key('text');
  const mutedText = key('mutedText');
  const border = key('border');
  const accent = key('accent');

  const onAccent = textOn(accent);
  const raised = mix(background, text, 0.12);
  const series = (turn: number): Oklch => ({
    l: mode === 'light' ? 0.55 : 0.72,
    c: Math.max(accent.c, 0.08),
    h: (accent.h + turn) % 360,
  });
  // Drawn as icons and thin lines, never as a fill.
  const secondary = [background, surface].reduce((color, on) => readable(color, on, 4.5), {
    l: mode === 'light' ? 0.55 : 0.72,
    c: 0.35 * accent.c,
    h: (accent.h + 150) % 360,
  });
  const syntax = Object.fromEntries(
    Object.entries(SYNTAX[mode]).map(([token, color]) => [token, readable(color, background, 4.5)])
  ) as Record<SyntaxToken, Oklch>;

  const derived: Record<Token, Oklch> = {
    background,
    foreground: text,
    card: surface,
    'card-foreground': text,
    popover: surface,
    'popover-foreground': text,
    primary: accent,
    'primary-foreground': onAccent,
    secondary,
    'secondary-foreground': textOn(secondary),
    muted: mix(background, text, 0.07),
    'muted-foreground': mutedText,
    accent: raised,
    'accent-foreground': text,
    destructive: DESTRUCTIVE[mode].fill,
    'destructive-foreground': DESTRUCTIVE[mode].text,
    border,
    input: border,
    ring: accent,
    'chart-1': series(150),
    'chart-2': accent,
    'chart-3': series(40),
    'chart-4': mutedText,
    'chart-5': series(210),
    sidebar: surface,
    'sidebar-foreground': text,
    'sidebar-primary': accent,
    'sidebar-primary-foreground': onAccent,
    'sidebar-accent': raised,
    'sidebar-accent-foreground': text,
    'sidebar-border': border,
    'sidebar-ring': accent,
    ...syntax,
  };

  return Object.fromEntries(
    TOKENS.map((token) => {
      const override = palette.overrides?.[token];
      const color = (override === undefined ? null : parseColor(override)) ?? derived[token];
      return [token, formatOklch(color)];
    })
  ) as Record<Token, string>;
}

export type StatusFamily = 'emerald' | 'amber' | 'rose' | 'red' | 'sky' | 'blue' | 'purple' | 'indigo';

export const STATUS_FAMILIES: Record<Status, readonly StatusFamily[]> = {
  success: ['emerald'],
  warning: ['amber'],
  danger: ['rose', 'red'],
  info: ['sky', 'blue'],
  special: ['purple', 'indigo'],
};

type Shade = [shade: number, lightness: number, chroma: (c: number) => number];

const STATUS_RAMPS: Record<Mode, Shade[]> = {
  light: [
    [200, 0.38, (c) => 0.8 * c],
    [300, 0.43, (c) => c],
    [400, 0.48, (c) => c],
    [500, 0.51, (c) => c],
    [600, 0.5, (c) => c],
    [950, 0.985, () => 0.015],
  ],
  dark: [
    [200, 0.9, (c) => 0.45 * c],
    [300, 0.83, (c) => 0.7 * c],
    [400, 0.77, (c) => c],
    [500, 0.68, (c) => c],
    [600, 0.53, (c) => c],
    [950, 0.24, (c) => 0.35 * c],
  ],
};

export function statusRamp(family: StatusFamily, { c, h }: Pick<Oklch, 'c' | 'h'>, mode: Mode): Record<string, string> {
  return Object.fromEntries(
    STATUS_RAMPS[mode].map(([shade, l, chroma]) => [`--color-${family}-${shade}`, formatOklch({ l, c: chroma(c), h })])
  );
}

export function statusVars(palette: ThemePalette, mode: Mode): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const status of STATUS) {
    const override = palette.overrides?.[status];
    const base = override === undefined ? null : parseColor(override);
    if (!base) continue;
    for (const family of STATUS_FAMILIES[status]) Object.assign(vars, statusRamp(family, base, mode));
  }
  return vars;
}

// The tint is `--search-match` in the dark block of index.css. A match becomes the selection,
// whose own tint in editorTheme.ts shows through it.
const SEARCH_MATCH_TINT = 0.45;
const SELECTION_TINT = 0.28;

/** The lowest contrast any syntax color has on the tint behind the selected search match. */
export function searchMatchContrast(palette: ThemePalette, mode: Mode): number {
  const tokens = deriveTokens(palette, mode);
  const color = (token: Token) => parseColor(tokens[token])!;
  const selection = composite(color('primary'), SELECTION_TINT, color('background'));
  const match = composite(color('primary'), SEARCH_MATCH_TINT, selection);
  return Math.min(
    ...TOKENS.filter((token) => token.startsWith('syntax-')).map((token) => contrast(color(token), match))
  );
}

/** Light mode always fills the match, in index.css. */
export function searchMatchVars(palette: ThemePalette, mode: Mode): Record<string, string> {
  if (mode === 'light' || searchMatchContrast(palette, mode) >= 4.5) return {};
  return { '--search-match': 'var(--primary)', '--search-match-text': 'var(--primary-foreground)' };
}
