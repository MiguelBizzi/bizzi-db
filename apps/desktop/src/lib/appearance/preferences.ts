import { parseColor } from './color';
import { DEFAULT_FONT_IDS, fontStack, parseFontId } from './fonts';
import { DEFAULT_THEME_ID, PRESETS } from './presets';
import {
  deriveTokens,
  KEY_COLORS,
  STATUS,
  searchMatchVars,
  statusVars,
  TOKENS,
  type KeyColors,
  type Mode,
  type Status,
  type Theme,
  type ThemeFonts,
  type ThemePalette,
  type Token,
} from './theme';

export type ModePreference = 'light' | 'dark' | 'system';

export interface AppearancePreferences {
  mode: ModePreference;
  themeId: string;
  customThemes: Theme[];
  // null means the theme's own font.
  uiFont: string | null;
  codeFont: string | null;
  uiSize: number;
  codeSize: number;
}

export const UI_SIZE = { min: 11, max: 16, default: 12 };
export const CODE_SIZE = { min: 10, max: 20, default: 12 };

export const DEFAULT_APPEARANCE: AppearancePreferences = {
  mode: 'dark',
  themeId: DEFAULT_THEME_ID,
  customThemes: [],
  uiFont: null,
  codeFont: null,
  uiSize: UI_SIZE.default,
  codeSize: CODE_SIZE.default,
};

export const COLOR_NAMES: readonly (Token | Status)[] = [...TOKENS, ...STATUS];

type Stored = Record<string, unknown>;

function isObject(value: unknown): value is Stored {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function isColor(value: unknown): value is string {
  return typeof value === 'string' && parseColor(value) !== null;
}

function parseSize(value: unknown, size: typeof UI_SIZE): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return size.default;
  return Math.min(size.max, Math.max(size.min, Math.round(value)));
}

function parsePalette(value: unknown): ThemePalette | null {
  if (!isObject(value) || !isObject(value.key)) return null;
  const stored = value.key;
  if (!KEY_COLORS.every((name) => isColor(stored[name]))) return null;
  const palette: ThemePalette = {
    key: Object.fromEntries(KEY_COLORS.map((name) => [name, stored[name]])) as KeyColors,
  };

  if (isObject(value.overrides)) {
    const overrides = value.overrides;
    const valid = COLOR_NAMES.filter((name) => isColor(overrides[name]));
    if (valid.length) palette.overrides = Object.fromEntries(valid.map((name) => [name, overrides[name]]));
  }
  if (Array.isArray(value.pinned)) {
    const pinned = value.pinned;
    const valid = COLOR_NAMES.filter((name) => pinned.includes(name));
    if (valid.length) palette.pinned = valid;
  }
  return palette;
}

function parseFonts(value: unknown): ThemeFonts {
  const stored = isObject(value) ? value : {};
  const fallback = PRESETS[0]!.fonts;
  return {
    sans: parseFontId(stored.sans, 'ui') ?? DEFAULT_FONT_IDS.ui,
    mono: parseFontId(stored.mono, 'code') ?? DEFAULT_FONT_IDS.code,
    label: stored.label === 'sans' || stored.label === 'mono' ? stored.label : fallback.label,
  };
}

function parseTheme(value: unknown): Theme | null {
  if (!isObject(value) || !isText(value.id) || !isText(value.name)) return null;
  const light = parsePalette(value.light);
  const dark = parsePalette(value.dark);
  if (!light || !dark) return null;
  return { id: value.id, name: value.name, light, dark, fonts: parseFonts(value.fonts) };
}

function parseCustomThemes(value: unknown): Theme[] {
  if (!Array.isArray(value)) return [];
  const taken = new Set(PRESETS.map((theme) => theme.id));
  const themes: Theme[] = [];
  for (const entry of value) {
    const theme = parseTheme(entry);
    if (!theme || taken.has(theme.id)) continue;
    taken.add(theme.id);
    themes.push(theme);
  }
  return themes;
}

export function parseAppearance(raw: string | null): AppearancePreferences {
  let stored: unknown;
  try {
    stored = JSON.parse(raw ?? 'null');
  } catch {
    return DEFAULT_APPEARANCE;
  }
  if (!isObject(stored)) return DEFAULT_APPEARANCE;
  const { mode, themeId, uiFont, codeFont } = stored;
  return {
    mode: mode === 'light' || mode === 'dark' || mode === 'system' ? mode : DEFAULT_APPEARANCE.mode,
    themeId: isText(themeId) ? themeId : DEFAULT_APPEARANCE.themeId,
    customThemes: parseCustomThemes(stored.customThemes),
    uiFont: parseFontId(uiFont, 'ui'),
    codeFont: parseFontId(codeFont, 'code'),
    uiSize: parseSize(stored.uiSize, UI_SIZE),
    codeSize: parseSize(stored.codeSize, CODE_SIZE),
  };
}

export function findTheme(prefs: AppearancePreferences): Theme {
  const matches = (theme: Theme) => theme.id === prefs.themeId;
  return PRESETS.find(matches) ?? prefs.customThemes.find(matches) ?? PRESETS[0]!;
}

/** Moves both sizes, each within its own range. */
export function changeTextSize(p: AppearancePreferences, step: 1 | -1): AppearancePreferences {
  const uiSize = parseSize(p.uiSize + step, UI_SIZE);
  const codeSize = parseSize(p.codeSize + step, CODE_SIZE);
  return uiSize === p.uiSize && codeSize === p.codeSize ? p : { ...p, uiSize, codeSize };
}

export function resetTextSize(p: AppearancePreferences): AppearancePreferences {
  if (p.uiSize === UI_SIZE.default && p.codeSize === CODE_SIZE.default) return p;
  return { ...p, uiSize: UI_SIZE.default, codeSize: CODE_SIZE.default };
}

/** Back to how the app first looked. The user's own themes are kept. */
export function resetAppearance(p: AppearancePreferences): AppearancePreferences {
  const next = { ...DEFAULT_APPEARANCE, customThemes: p.customThemes };
  const names = Object.keys(next) as (keyof AppearancePreferences)[];
  return names.every((name) => p[name] === next[name]) ? p : next;
}

export function resolveMode(pref: ModePreference, systemDark: boolean): Mode {
  if (pref !== 'system') return pref;
  return systemDark ? 'dark' : 'light';
}

export interface ResolvedAppearance {
  mode: Mode;
  vars: Record<string, string>;
}

// index.css already is the default theme, so it only writes what the user overrode.
function fontVars(theme: Theme, { uiFont, codeFont }: AppearancePreferences): Record<string, string> {
  const own = theme.id === DEFAULT_THEME_ID ? null : theme.fonts;
  const sans = uiFont ?? own?.sans;
  const mono = codeFont ?? own?.mono;
  const vars: Record<string, string> = {};
  if (sans) vars['--font-sans'] = fontStack(sans, 'ui');
  if (mono) vars['--font-mono'] = fontStack(mono, 'code');

  if (uiFont || theme.fonts.label === 'sans') {
    if (sans) vars['--font-label'] = vars['--font-sans']!;
  } else if (mono) {
    vars['--font-label'] = vars['--font-mono']!;
  }
  return vars;
}

/** The code font as a value, for text measured or laid out in JavaScript. */
export function codeFontStack(prefs: AppearancePreferences): string {
  return fontStack(prefs.codeFont ?? findTheme(prefs).fonts.mono, 'code');
}

function sizeVars({ uiSize, codeSize }: AppearancePreferences): Record<string, string> {
  const vars: Record<string, string> = {};
  if (uiSize !== UI_SIZE.default) vars['--ui-scale'] = String(uiSize / UI_SIZE.default);
  if (codeSize !== CODE_SIZE.default) vars['--text-data'] = `${codeSize}px`;
  return vars;
}

export function resolveAppearance(prefs: AppearancePreferences, mode: Mode): ResolvedAppearance {
  const theme = findTheme(prefs);
  const own = { ...fontVars(theme, prefs), ...sizeVars(prefs) };
  if (theme.id === DEFAULT_THEME_ID) return { mode, vars: own };
  const tokens = Object.entries(deriveTokens(theme[mode], mode)).map(([token, value]) => [`--${token}`, value]);
  const vars = {
    ...Object.fromEntries(tokens),
    ...statusVars(theme[mode], mode),
    ...searchMatchVars(theme[mode], mode),
    ...own,
  };
  return { mode, vars };
}
