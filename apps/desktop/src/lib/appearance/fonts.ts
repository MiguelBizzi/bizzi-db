import type { SystemFont } from '@db/shared';

export type FontRole = 'ui' | 'code';

export interface BundledFont {
  id: string;
  label: string;
  family: string;
  roles: FontRole[];
}

const BUNDLED: [id: string, name: string, roles: FontRole[]][] = [
  ['geist-mono', 'Geist Mono', ['ui', 'code']],
  ['jetbrains-mono', 'JetBrains Mono', ['ui', 'code']],
  ['geist', 'Geist', ['ui']],
  ['inter', 'Inter', ['ui']],
  ['ibm-plex-sans', 'IBM Plex Sans', ['ui']],
  ['fira-code', 'Fira Code', ['code']],
  ['source-code-pro', 'Source Code Pro', ['code']],
];

export const BUNDLED_FONTS: readonly BundledFont[] = BUNDLED.map(([id, name, roles]) => ({
  id,
  label: name,
  family: `${name} Variable`,
  roles,
}));

export const DEFAULT_FONT_IDS: Record<FontRole, string> = { ui: 'geist-mono', code: 'jetbrains-mono' };

const SYSTEM_PREFIX = 'system:';
const MAX_FAMILY_LENGTH = 200;
const MONOSPACE = 'ui-monospace, monospace';
const SANS_SERIF = 'system-ui, sans-serif';

const bundled = (id: string, role: FontRole) =>
  BUNDLED_FONTS.find((font) => font.id === id && font.roles.includes(role));

function isFamilyName(name: string): boolean {
  return name.trim() !== '' && name.length <= MAX_FAMILY_LENGTH && !/\p{Cc}/u.test(name);
}

export function parseFontId(value: unknown, role: FontRole): string | null {
  if (typeof value !== 'string') return null;
  if (value.startsWith(SYSTEM_PREFIX)) return isFamilyName(value.slice(SYSTEM_PREFIX.length)) ? value : null;
  return bundled(value, role) ? value : null;
}

const quote = (family: string) => `"${family.replace(/["\\]/g, '\\$&')}"`;

export function fontStack(id: string, role: FontRole): string {
  const valid = parseFontId(id, role) ?? DEFAULT_FONT_IDS[role];
  if (valid.startsWith(SYSTEM_PREFIX)) {
    return `${quote(valid.slice(SYSTEM_PREFIX.length))}, ${role === 'code' ? MONOSPACE : SANS_SERIF}`;
  }
  const font = bundled(valid, role)!;
  return `${quote(font.family)}, ${font.roles.includes('code') ? MONOSPACE : SANS_SERIF}`;
}

export function fontLabel(id: string): string {
  if (id.startsWith(SYSTEM_PREFIX)) return id.slice(SYSTEM_PREFIX.length);
  return BUNDLED_FONTS.find((font) => font.id === id)?.label ?? id;
}

export interface FontOption {
  value: string;
  label: string;
  group: 'Bundled' | 'Installed';
  /** Chosen earlier, but not among the fonts found on this computer. */
  missing?: true;
}

export function fontOptions(role: FontRole, installed: SystemFont[]): FontOption[] {
  const shipped = BUNDLED_FONTS.filter((font) => font.roles.includes(role));
  const taken = new Set(shipped.flatMap((font) => [font.label.toLowerCase(), font.family.toLowerCase()]));
  return [
    ...shipped.map((font) => ({ value: font.id, label: font.label, group: 'Bundled' as const })),
    ...installed
      .filter((font) => (role === 'ui' || font.monospaced) && isFamilyName(font.family))
      .filter((font) => !taken.has(font.family.toLowerCase()))
      .map((font) => ({
        value: `${SYSTEM_PREFIX}${font.family}`,
        label: font.family,
        group: 'Installed' as const,
      })),
  ];
}

/** Keeps the chosen font listed, or the select would show another one in its place. */
export function optionsWithCurrent(options: FontOption[], current: string | null): FontOption[] {
  if (current === null || options.some((option) => option.value === current)) return options;
  return [...options, { value: current, label: fontLabel(current), group: 'Installed', missing: true }];
}
