import { contrast, formatOklch, parseColor } from './color';
import { COLOR_NAMES, type AppearancePreferences } from './preferences';
import { DEFAULT_THEME_ID, PRESETS } from './presets';
import {
  deriveTokens,
  TOKENS,
  type KeyColors,
  type Mode,
  type Status,
  type Theme,
  type ThemePalette,
  type Token,
} from './theme';

export const THEME_NAME_LENGTH = 40;

/** `n` counts from 1, which reads as a plain copy without a number. */
export type CopyName = (source: string, n: number) => string;

export type ColorName = Token | Status;

/** The tokens `deriveTokens` computes from each key color, which a test keeps true. */
export const KEY_TOKENS = {
  background: ['background', 'secondary', 'muted', 'accent', 'sidebar-accent', ...TOKENS.filter((t) => t.startsWith('syntax-'))],
  surface: ['card', 'popover', 'sidebar'],
  text: [
    'foreground',
    'card-foreground',
    'popover-foreground',
    'secondary',
    'secondary-foreground',
    'muted',
    'accent',
    'accent-foreground',
    'sidebar-foreground',
    'sidebar-accent',
    'sidebar-accent-foreground',
  ],
  mutedText: ['muted-foreground', 'chart-4'],
  border: ['border', 'input', 'sidebar-border'],
  accent: [
    'primary',
    'primary-foreground',
    'ring',
    'chart-1',
    'chart-2',
    'chart-3',
    'chart-5',
    'sidebar-primary',
    'sidebar-primary-foreground',
    'sidebar-ring',
  ],
} as const satisfies Record<keyof KeyColors, readonly Token[]>;

/** Every color a theme can set besides its six key colors. */
export const ADVANCED_GROUPS = [
  { id: 'surfaces', colors: ['card', 'popover', 'muted', 'sidebar', 'sidebar-accent', 'sidebar-border'] },
  {
    id: 'text',
    colors: [
      'card-foreground',
      'popover-foreground',
      'accent-foreground',
      'sidebar-foreground',
      'sidebar-accent-foreground',
    ],
  },
  {
    id: 'controls',
    colors: [
      'primary-foreground',
      'secondary',
      'secondary-foreground',
      'accent',
      'input',
      'ring',
      'sidebar-primary',
      'sidebar-primary-foreground',
      'sidebar-ring',
    ],
  },
  {
    id: 'status',
    colors: ['success', 'warning', 'danger', 'info', 'special', 'destructive', 'destructive-foreground'],
  },
  { id: 'charts', colors: ['chart-1', 'chart-2', 'chart-3', 'chart-4', 'chart-5'] },
  {
    id: 'sql',
    colors: [
      'syntax-keyword',
      'syntax-string',
      'syntax-constant',
      'syntax-function',
      'syntax-type',
      'syntax-operator',
      'syntax-punctuation',
      'syntax-comment',
    ],
  },
] as const satisfies readonly { id: string; colors: readonly ColorName[] }[];

const sameColor = (a: string, b: string) => {
  const [x, y] = [parseColor(a), parseColor(b)];
  return x !== null && y !== null && formatOklch(x) === formatOklch(y);
};

function limitName(name: string, length = THEME_NAME_LENGTH): string {
  // Spread, so an emoji at the limit is kept or dropped as a whole.
  return [...name.trim()].slice(0, length).join('').trim();
}

const isPreset = (id: string) => PRESETS.some((theme) => theme.id === id);

export function isCustomTheme(p: AppearancePreferences, id: string): boolean {
  return p.customThemes.some((theme) => theme.id === id);
}

export function newThemeId(): string {
  return `custom-${crypto.randomUUID()}`;
}

function editTheme(p: AppearancePreferences, id: string, edit: (theme: Theme) => Theme): AppearancePreferences {
  const theme = p.customThemes.find((candidate) => candidate.id === id);
  if (!theme) return p;
  const next = edit(theme);
  if (next === theme) return p;
  return { ...p, customThemes: p.customThemes.map((candidate) => (candidate === theme ? next : candidate)) };
}

/** `key`, the overrides that `keep` lets through and the pins that remain, without empty leftovers. */
function buildPalette(
  key: KeyColors,
  overrides: ThemePalette['overrides'],
  pinned: readonly ColorName[],
  keep: (name: ColorName, value: string) => boolean = () => true
): ThemePalette {
  const kept = COLOR_NAMES.filter((name) => overrides?.[name] !== undefined && keep(name, overrides[name]));
  const pins = COLOR_NAMES.filter((name) => pinned.includes(name));
  return {
    key,
    ...(kept.length && { overrides: Object.fromEntries(kept.map((name) => [name, overrides![name]])) }),
    ...(pins.length && { pinned: pins }),
  };
}

function unusedCopyName(p: AppearancePreferences, source: string, copyName: CopyName): string {
  const taken = new Set([...PRESETS, ...p.customThemes].map((theme) => theme.name));
  for (let n = 1; ; n++) {
    const added = [...copyName('', n)].length;
    const name = limitName(copyName(limitName(source, THEME_NAME_LENGTH - added), n));
    if (!taken.has(name)) return name;
  }
}

/** Copies a theme and selects the copy. */
export function createCustomTheme(
  p: AppearancePreferences,
  sourceId: string,
  newId: string,
  copyName: CopyName
): AppearancePreferences {
  const source = [...PRESETS, ...p.customThemes].find((theme) => theme.id === sourceId);
  if (!source || isPreset(newId) || isCustomTheme(p, newId)) return p;
  const copy: Theme = { ...source, id: newId, name: unusedCopyName(p, source.name, copyName) };
  return { ...p, themeId: newId, customThemes: [...p.customThemes, copy] };
}

export function renameTheme(p: AppearancePreferences, id: string, name: string): AppearancePreferences {
  const next = limitName(name);
  return editTheme(p, id, (theme) => (next === '' || next === theme.name ? theme : { ...theme, name: next }));
}

/**
 * Also drops the overrides a copied theme brought along for colors that should now follow this key:
 * those derived from it, and those that were set to its old value.
 */
export function setKeyColor(
  p: AppearancePreferences,
  id: string,
  mode: Mode,
  key: keyof KeyColors,
  value: string
): AppearancePreferences {
  if (parseColor(value) === null) return p;
  return editTheme(p, id, (theme) => {
    const palette = theme[mode];
    const old = palette.key[key];
    if (sameColor(old, value)) return theme;
    const pinned = palette.pinned ?? [];
    const derived: readonly ColorName[] = KEY_TOKENS[key];
    const keep = (name: ColorName, color: string) =>
      pinned.includes(name) || (!derived.includes(name) && !sameColor(color, old));
    return { ...theme, [mode]: buildPalette({ ...palette.key, [key]: value }, palette.overrides, pinned, keep) };
  });
}

/** Pins a color, or with `null` lets it follow the key colors again. */
export function setOverride(
  p: AppearancePreferences,
  id: string,
  mode: Mode,
  token: ColorName,
  value: string | null
): AppearancePreferences {
  if (value !== null && parseColor(value) === null) return p;
  return editTheme(p, id, (theme) => {
    const { key, overrides, pinned = [] } = theme[mode];
    const others = pinned.filter((name) => name !== token);
    return {
      ...theme,
      [mode]:
        value === null
          ? buildPalette(key, overrides, others, (name) => name !== token)
          : buildPalette(key, { ...overrides, [token]: value }, [...others, token]),
    };
  });
}

export function deleteTheme(p: AppearancePreferences, id: string): AppearancePreferences {
  if (!isCustomTheme(p, id)) return p;
  return {
    ...p,
    themeId: p.themeId === id ? DEFAULT_THEME_ID : p.themeId,
    customThemes: p.customThemes.filter((theme) => theme.id !== id),
  };
}

type TokenPair = readonly [text: Token, on: Token];

const SURFACES = ['card', 'popover', 'sidebar'] as const;
const onSurfaces = (text: Token): TokenPair[] => SURFACES.map((surface) => [text, surface]);

const CONTRAST_PAIRS = {
  textOnBackground: [['foreground', 'background']],
  textOnSurface: [
    ...onSurfaces('foreground'),
    ['card-foreground', 'card'],
    ['popover-foreground', 'popover'],
    ['sidebar-foreground', 'sidebar'],
  ],
  mutedOnBackground: [['muted-foreground', 'background']],
  mutedOnSurface: onSurfaces('muted-foreground'),
  accentOnBackground: [['primary', 'background']],
  accentOnSurface: [...onSurfaces('primary'), ['sidebar-primary', 'sidebar']],
  buttonOnAccent: [
    ['primary-foreground', 'primary'],
    ['sidebar-primary-foreground', 'sidebar-primary'],
  ],
  sqlOnBackground: ADVANCED_GROUPS.find(({ id }) => id === 'sql')!.colors.map((token) => [token as Token, 'background']),
} satisfies Record<string, readonly TokenPair[]>;

export type ContrastPair = keyof typeof CONTRAST_PAIRS;

export interface ContrastWarning {
  pair: ContrastPair;
  /** Rounded down to one decimal, so it never reads as the ratio it misses. */
  ratio: number;
  required: number;
}

const REQUIRED_CONTRAST = 4.5;

/** Measures the resolved colors: derived ones do not always reach their target either. */
export function contrastWarnings(theme: Theme, mode: Mode): ContrastWarning[] {
  const tokens = deriveTokens(theme[mode], mode);
  const color = (token: Token) => parseColor(tokens[token])!;
  return (Object.entries(CONTRAST_PAIRS) as [ContrastPair, readonly TokenPair[]][]).flatMap(([pair, tokenPairs]) => {
    const worst = Math.min(...tokenPairs.map(([text, on]) => contrast(color(text), color(on))));
    // Tokens are rounded when written, which can leave a derived color a hair under its target.
    const ratio = Math.round(worst * 100) / 100;
    return ratio < REQUIRED_CONTRAST
      ? [{ pair, ratio: Math.floor(ratio * 10) / 10, required: REQUIRED_CONTRAST }]
      : [];
  });
}
