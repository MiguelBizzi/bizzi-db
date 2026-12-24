import colors from 'tailwindcss/colors';
import { fontStack } from './fonts';
import {
  deriveTokens,
  STATUS_FAMILIES,
  statusRamp,
  statusVars,
  type Mode,
  type Status,
  type StatusFamily,
  type Theme,
  type ThemePalette,
} from './theme';

// The hues of the light ramp in index.css. A preview cannot inherit that ramp: it is only there
// while the page itself is light.
const LIGHT_STATUS: Record<StatusFamily, { c: number; h: number }> = {
  amber: { c: 0.12, h: 75 },
  emerald: { c: 0.12, h: 160 },
  rose: { c: 0.18, h: 16 },
  red: { c: 0.18, h: 25 },
  sky: { c: 0.12, h: 240 },
  blue: { c: 0.15, h: 255 },
  purple: { c: 0.18, h: 303 },
  indigo: { c: 0.16, h: 277 },
};

function defaultStatusVars(mode: Mode): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const [family, base] of Object.entries(LIGHT_STATUS) as [StatusFamily, { c: number; h: number }][]) {
    const light = statusRamp(family, base, 'light');
    if (mode === 'light') {
      Object.assign(vars, light);
      continue;
    }
    for (const name of Object.keys(light)) {
      const shade = name.slice(name.lastIndexOf('-') + 1);
      vars[name] = colors[family][shade as '200'];
    }
  }
  return vars;
}

/** The chosen color, or the default shade the app uses for text and icons. */
export function statusColor(palette: ThemePalette, mode: Mode, status: Status): string {
  const chosen = palette.overrides?.[status];
  if (chosen !== undefined) return chosen;
  const shade = defaultStatusVars(mode)[`--color-${STATUS_FAMILIES[status][0]}-400`]!;
  // Tailwind writes the lightness as a percentage, which themes do not use.
  return shade.replace(/([\d.]+)%/, (_, percent) => String(Number(percent) / 100));
}

/**
 * Everything a theme sets, spelled out, for an element that shows `theme` inside a page in another
 * theme or mode. Classes with `dark:` still follow the page, so a preview must not use them.
 */
export function previewVars(theme: Theme, mode: Mode): Record<string, string> {
  const palette = theme[mode];
  const sans = fontStack(theme.fonts.sans, 'ui');
  const mono = fontStack(theme.fonts.mono, 'code');
  return {
    ...Object.fromEntries(Object.entries(deriveTokens(palette, mode)).map(([token, value]) => [`--${token}`, value])),
    ...defaultStatusVars(mode),
    ...statusVars(palette, mode),
    '--font-sans': sans,
    '--font-mono': mono,
    '--font-label': theme.fonts.label === 'sans' ? sans : mono,
  };
}
