import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BUNDLED_FONTS, fontLabel, fontOptions, fontStack, optionsWithCurrent, parseFontId } from './fonts';
import { PRESETS } from './presets';

const APP = join(import.meta.dir, '..', '..', '..');
const read = (path: string) => readFileSync(join(APP, path), 'utf8');

describe('BUNDLED_FONTS', () => {
  test('covers every preset font in its role', () => {
    const roles = (id: string) => BUNDLED_FONTS.find((font) => font.id === id)?.roles ?? [];
    for (const theme of PRESETS) {
      expect(roles(theme.fonts.sans)).toContain('ui');
      expect(roles(theme.fonts.mono)).toContain('code');
    }
  });

  test('is installed as a variable package and imported by the app', () => {
    const main = read('src/main.tsx');
    const dependencies = JSON.parse(read('package.json')).dependencies;
    for (const font of BUNDLED_FONTS) {
      expect(dependencies[`@fontsource-variable/${font.id}`]).toBeDefined();
      expect(main).toContain(`import '@fontsource-variable/${font.id}';`);
      const css = read(`node_modules/@fontsource-variable/${font.id}/index.css`);
      expect(css).toContain(`font-family: '${font.family}';`);
    }
  });

  test('imports italics for the code fonts that SQL comments need', () => {
    const main = read('src/main.tsx');
    expect(main).toContain("import '@fontsource-variable/jetbrains-mono/wght-italic.css';");
    expect(main).toContain("import '@fontsource-variable/source-code-pro/wght-italic.css';");
  });
});

describe('fontStack', () => {
  test('quotes a bundled family and adds its fallbacks', () => {
    expect(fontStack('jetbrains-mono', 'code')).toBe('"JetBrains Mono Variable", ui-monospace, monospace');
    expect(fontStack('geist-mono', 'ui')).toBe('"Geist Mono Variable", ui-monospace, monospace');
    expect(fontStack('inter', 'ui')).toBe('"Inter Variable", system-ui, sans-serif');
  });

  test('escapes an installed family name', () => {
    expect(fontStack('system:A"B\\C', 'ui')).toBe('"A\\"B\\\\C", system-ui, sans-serif');
    expect(fontStack('system:Menlo', 'code')).toBe('"Menlo", ui-monospace, monospace');
  });

  test.each([
    ['gone', 'ui', 'geist-mono'],
    ['gone', 'code', 'jetbrains-mono'],
    ['inter', 'code', 'jetbrains-mono'],
    ['system:', 'ui', 'geist-mono'],
    ['system:a\nb', 'code', 'jetbrains-mono'],
  ] as const)('gives the Bizzi font for %p as %s', (id, role, fallback) => {
    expect(fontStack(id, role)).toBe(fontStack(fallback, role));
  });
});

describe('parseFontId', () => {
  test('accepts a bundled id for its role and an installed family', () => {
    expect(parseFontId('inter', 'ui')).toBe('inter');
    expect(parseFontId('fira-code', 'code')).toBe('fira-code');
    expect(parseFontId(`system:${'a'.repeat(200)}`, 'ui')).toBe(`system:${'a'.repeat(200)}`);
  });

  test.each([
    null,
    3,
    '',
    'inter ',
    'fira-code',
    'Inter',
    'system:',
    'system:   ',
    `system:${'a'.repeat(201)}`,
    'system:a\u0000b',
    'system:a\u007fb',
    'url(x)',
  ])('rejects %p for the interface', (value) => {
    expect(parseFontId(value, 'ui')).toBeNull();
  });
});

describe('fontOptions', () => {
  const installed = [
    { family: 'Fira Code', monospaced: true },
    { family: 'Helvetica', monospaced: false },
    { family: 'inter', monospaced: false },
    { family: 'JetBrains Mono', monospaced: true },
    { family: 'Menlo', monospaced: true },
    { family: 'bad\nname', monospaced: true },
  ];
  const installedLabels = (role: 'ui' | 'code') =>
    fontOptions(role, installed)
      .filter((option) => option.group === 'Installed')
      .map((option) => option.label);

  test('lists the bundled fonts of the role first', () => {
    expect(fontOptions('code', [])).toEqual([
      { value: 'geist-mono', label: 'Geist Mono', group: 'Bundled' },
      { value: 'jetbrains-mono', label: 'JetBrains Mono', group: 'Bundled' },
      { value: 'fira-code', label: 'Fira Code', group: 'Bundled' },
      { value: 'source-code-pro', label: 'Source Code Pro', group: 'Bundled' },
    ]);
    expect(fontOptions('ui', []).map((option) => option.value)).toEqual([
      'geist-mono',
      'jetbrains-mono',
      'geist',
      'inter',
      'ibm-plex-sans',
    ]);
  });

  test('offers only monospaced installed fonts for code, without repeating bundled ones', () => {
    expect(installedLabels('code')).toEqual(['Menlo']);
  });

  test('keeps an installed font whose bundled twin is not offered for the role', () => {
    expect(installedLabels('ui')).toEqual(['Fira Code', 'Helvetica', 'Menlo']);
    expect(fontOptions('ui', installed).find((option) => option.label === 'Menlo')!.value).toBe('system:Menlo');
  });
});

describe('optionsWithCurrent', () => {
  const options = fontOptions('ui', [{ family: 'Menlo', monospaced: true }]);

  test('changes nothing while the theme font or a listed font is chosen', () => {
    expect(optionsWithCurrent(options, null)).toEqual(options);
    expect(optionsWithCurrent(options, 'inter')).toEqual(options);
    expect(optionsWithCurrent(options, 'system:Menlo')).toEqual(options);
  });

  test('keeps a font that is no longer installed, marked as missing', () => {
    expect(optionsWithCurrent(options, 'system:Gone Sans')).toEqual([
      ...options,
      { value: 'system:Gone Sans', label: 'Gone Sans', group: 'Installed', missing: true },
    ]);
  });
});

test('fontLabel names bundled and installed fonts', () => {
  expect(fontLabel('ibm-plex-sans')).toBe('IBM Plex Sans');
  expect(fontLabel('system:Menlo')).toBe('Menlo');
});

describe('the default stylesheet', () => {
  const css = read('src/index.css');
  const block = (selector: string) => css.match(new RegExp(`^${selector} \\{([\\s\\S]*?)^\\}`, 'm'))![1]!;

  test.each([':root', '\\.dark'])('%s declares the Bizzi stacks', (selector) => {
    const declared = block(selector);
    expect(declared).toContain(`--font-sans: ${fontStack('geist-mono', 'ui')};`);
    expect(declared).toContain(`--font-mono: ${fontStack('jetbrains-mono', 'code')};`);
    expect(declared).toContain(`--font-label: ${fontStack('jetbrains-mono', 'code')};`);
  });

  test('exposes the label font to Tailwind', () => {
    expect(css).toContain('--font-label: var(--font-label);');
  });
});

test('fonts are never fetched from Google', () => {
  for (const path of ['index.html', 'src-tauri/tauri.conf.json']) {
    expect(read(path)).not.toMatch(/googleapis|gstatic/);
  }
});

test('no component names a font family', () => {
  const root = join(APP, 'src', 'components');
  const offenders = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter(
    (path) => /\.tsx?$/.test(path) && readFileSync(join(root, path), 'utf8').includes('JetBrains')
  );
  expect(offenders).toEqual([]);
});
