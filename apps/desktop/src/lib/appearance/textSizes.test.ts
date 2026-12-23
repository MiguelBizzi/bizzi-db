import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { cssBlock, cssVariables, indexCss } from '../indexCss.testing';

const components = new URL('../../components/', import.meta.url);
// ERD nodes are laid out from pixel constants, so their text cannot follow the root font size.
const PIXEL_SIZED = ['SchemaView/InteractiveErd.tsx'];

describe('interface text sizes', () => {
  test('the root font size follows --ui-scale', () => {
    expect(cssBlock('html')).toContain('font-size: calc(16px * var(--ui-scale, 1));');
  });

  test('no component sets a text size in pixels', () => {
    const files = [...new Bun.Glob('**/*.{ts,tsx}').scanSync({ cwd: fileURLToPath(components) })];
    expect(files.length).toBeGreaterThan(50);
    const offenders = files.filter(
      (file) =>
        !PIXEL_SIZED.includes(file) && /text-\[[\d.]+px\]/.test(readFileSync(new URL(file, components), 'utf8'))
    );
    expect(offenders).toEqual([]);
  });
});

describe('data text size', () => {
  test('is 12px by default, with the line height of text-xs', () => {
    expect(cssVariables(':root')['text-data']).toBe('12px');
    expect(indexCss).toContain('--text-data: var(--text-data);');
    expect(indexCss).toContain('--text-data--line-height: calc(1 / 0.75);');
  });

  // Virtual rows have a pixel height, so a rem length inside one would follow the interface size.
  test.each(['TableView/GridRow.tsx', 'DocumentView/DocumentResultRow.tsx'])('%s has no rem length', (file) => {
    const source = readFileSync(new URL(file, components), 'utf8');
    const rem = /(?<![\w-])-?(?:[pm][xytrbl]?|gap(?:-[xy])?|[wh]|size|top|right|bottom|left|inset(?:-[xy])?|leading)-(?!0\b)\d[\d.]*(?![\w%/])|\btext-(?:xs|sm|base|lg)\b|\d+rem\b/g;
    expect(source.match(rem) ?? []).toEqual([]);
  });
});
