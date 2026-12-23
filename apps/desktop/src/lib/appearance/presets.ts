import { KEY_COLORS, type KeyColors, type Theme, type ThemeFonts } from './theme';

export const DEFAULT_THEME_ID = 'bizzi';

// Positional because hardcodedCopy.test.ts reads a `mutedText:` literal as UI copy.
function keyColors(...values: [string, string, string, string, string, string]): KeyColors {
  return Object.fromEntries(KEY_COLORS.map((name, index) => [name, values[index]!])) as KeyColors;
}

function themeFonts(sans: string, mono: string, label: ThemeFonts['label'] = 'sans'): ThemeFonts {
  return { sans, mono, label };
}

export const PRESETS: readonly Theme[] = [
  {
    id: DEFAULT_THEME_ID,
    name: 'Bizzi',
    light: {
      key: keyColors(
        'oklch(1 0 0)',
        'oklch(0.967 0.0029 264.5419)',
        'oklch(0.2101 0.0318 264.6645)',
        'oklch(0.51 0.0234 264.36)',
        'oklch(0.9276 0.0058 264.5313)',
        'oklch(0.55 0.13 48.5)',
      ),
      overrides: {
        card: 'oklch(1 0 0)',
        popover: 'oklch(1 0 0)',
        secondary: 'oklch(0.536 0.0398 196.028)',
        'secondary-foreground': 'oklch(1 0 0)',
        muted: 'oklch(0.967 0.0029 264.5419)',
        accent: 'oklch(0.9491 0 0)',
        'destructive-foreground': 'oklch(0.9851 0 0)',
        'chart-1': 'oklch(0.594 0.0443 196.0233)',
        'chart-2': 'oklch(0.7214 0.1337 49.9802)',
        'chart-3': 'oklch(0.8721 0.0864 68.5474)',
        'chart-4': 'oklch(0.6268 0 0)',
        'chart-5': 'oklch(0.683 0 0)',
        'sidebar-accent': 'oklch(1 0 0)',
      },
    },
    dark: {
      key: keyColors(
        'oklch(0.1797 0.0043 308.1928)',
        'oklch(0.1822 0 0)',
        'oklch(0.8109 0 0)',
        'oklch(0.6268 0 0)',
        'oklch(0.252 0 0)',
        'oklch(0.7214 0.1337 49.9802)',
      ),
      overrides: {
        popover: 'oklch(0.1797 0.0043 308.1928)',
        'primary-foreground': 'oklch(0.1797 0.0043 308.1928)',
        secondary: 'oklch(0.594 0.0443 196.0233)',
        'secondary-foreground': 'oklch(0.1797 0.0043 308.1928)',
        muted: 'oklch(0.252 0 0)',
        accent: 'oklch(0.3211 0 0)',
        destructive: 'oklch(0.65 0.2 25)',
        'destructive-foreground': 'oklch(0.96 0.02 25)',
        'chart-1': 'oklch(0.594 0.0443 196.0233)',
        'chart-3': 'oklch(0.8721 0.0864 68.5474)',
        'chart-5': 'oklch(0.683 0 0)',
        'sidebar-primary-foreground': 'oklch(0.1797 0.0043 308.1928)',
        'sidebar-accent': 'oklch(0.3211 0 0)',
      },
    },
    fonts: themeFonts('geist-mono', 'jetbrains-mono', 'mono'),
  },
  {
    id: 'graphite',
    name: 'Graphite',
    light: {
      key: keyColors(
        'oklch(0.9702 0 0)',
        'oklch(0.945 0 0)',
        'oklch(0.27 0 0)',
        'oklch(0.49 0 0)',
        'oklch(0.8576 0 0)',
        'oklch(0.42 0 0)',
      ),
    },
    dark: {
      key: keyColors(
        'oklch(0.2178 0 0)',
        'oklch(0.2435 0 0)',
        'oklch(0.8853 0 0)',
        'oklch(0.69 0 0)',
        'oklch(0.329 0 0)',
        'oklch(0.78 0 0)',
      ),
    },
    fonts: themeFonts('inter', 'jetbrains-mono'),
  },
  {
    id: 'contrast',
    name: 'Contrast',
    light: {
      key: keyColors(
        'oklch(1 0 0)',
        'oklch(0.97 0 0)',
        'oklch(0 0 0)',
        'oklch(0.4 0 0)',
        'oklch(0.8 0 0)',
        'oklch(0 0 0)',
      ),
    },
    dark: {
      key: keyColors(
        'oklch(0 0 0)',
        'oklch(0.14 0 0)',
        'oklch(1 0 0)',
        'oklch(0.78 0 0)',
        'oklch(0.36 0 0)',
        'oklch(1 0 0)',
      ),
    },
    fonts: themeFonts('geist', 'geist-mono'),
  },
  {
    id: 'clay',
    name: 'Clay',
    light: {
      key: keyColors(
        'oklch(0.9818 0.0054 95.1)',
        'oklch(0.9585 0.008 98.9)',
        'oklch(0.29 0.0269 95.7)',
        'oklch(0.5 0.012 97.4)',
        'oklch(0.8847 0.0069 97.4)',
        'oklch(0.535 0.135 39)',
      ),
    },
    dark: {
      key: keyColors(
        'oklch(0.2357 0.0024 67.7)',
        'oklch(0.2679 0.0036 106.6)',
        'oklch(0.88 0.0142 93)',
        'oklch(0.72 0.0169 99)',
        'oklch(0.3618 0.0101 106.9)',
        'oklch(0.735 0.12 38.8)',
      ),
    },
    fonts: themeFonts('ibm-plex-sans', 'source-code-pro'),
  },
  {
    id: 'cobalt',
    name: 'Cobalt',
    light: {
      key: keyColors(
        'oklch(1 0 0)',
        'oklch(0.975 0.004 255)',
        'oklch(0.26 0.02 262)',
        'oklch(0.5 0.0234 264.4)',
        'oklch(0.9276 0.0058 264.5)',
        'oklch(0.52 0.19 259.8)',
      ),
    },
    dark: {
      key: keyColors(
        'oklch(0.2046 0.008 262)',
        'oklch(0.235 0.011 262)',
        'oklch(0.9219 0.004 262)',
        'oklch(0.7155 0.012 262)',
        'oklch(0.335 0.014 262)',
        'oklch(0.72 0.135 256)',
      ),
    },
    fonts: themeFonts('inter', 'jetbrains-mono'),
  },
  {
    id: 'grove',
    name: 'Grove',
    light: {
      key: keyColors(
        'oklch(0.978 0.0074 95)',
        'oklch(0.95 0.0142 110)',
        'oklch(0.28 0.03 150)',
        'oklch(0.475 0.03 145)',
        'oklch(0.8805 0.0208 110)',
        'oklch(0.47 0.12 146)',
      ),
    },
    dark: {
      key: keyColors(
        'oklch(0.215 0.014 155)',
        'oklch(0.247 0.017 153)',
        'oklch(0.915 0.0097 120)',
        'oklch(0.72 0.018 140)',
        'oklch(0.345 0.02 150)',
        'oklch(0.76 0.13 148)',
      ),
    },
    fonts: themeFonts('geist', 'source-code-pro'),
  },
  {
    id: 'harbor',
    name: 'Harbor',
    light: {
      key: keyColors(
        'oklch(0.9824 0.004 236)',
        'oklch(0.952 0.008 236)',
        'oklch(0.27 0.03 245)',
        'oklch(0.49 0.028 243)',
        'oklch(0.895 0.012 240)',
        'oklch(0.5 0.09 215)',
      ),
    },
    dark: {
      key: keyColors(
        'oklch(0.245 0.022 250)',
        'oklch(0.278 0.025 250)',
        'oklch(0.9219 0.008 240)',
        'oklch(0.735 0.02 243)',
        'oklch(0.375 0.025 248)',
        'oklch(0.79 0.095 205)',
      ),
    },
    fonts: themeFonts('ibm-plex-sans', 'fira-code'),
  },
];
