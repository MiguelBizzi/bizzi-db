import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { cssBlock } from '../indexCss.testing';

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
