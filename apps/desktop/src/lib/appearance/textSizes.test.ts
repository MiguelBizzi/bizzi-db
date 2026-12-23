import { describe, expect, test } from 'bun:test';
import { componentSource, componentSources } from '../componentSources.testing';
import { cssBlock, cssVariables, indexCss } from '../indexCss.testing';

// ERD nodes are laid out from pixel constants, so their text cannot follow the root font size.
const PIXEL_SIZED = ['SchemaView/InteractiveErd.tsx'];

describe('interface text sizes', () => {
  test('the root font size follows --ui-scale', () => {
    expect(cssBlock('html')).toContain('font-size: calc(16px * var(--ui-scale, 1));');
  });

  test('no component sets a text size in pixels', () => {
    const offenders = componentSources().filter(
      ({ file, source }) => !PIXEL_SIZED.includes(file) && /text-\[[\d.]+px\]/.test(source)
    );
    expect(offenders.map(({ file }) => file)).toEqual([]);
  });
});

describe('data text size', () => {
  test('is 12px by default, with the line height of text-xs', () => {
    expect(cssVariables(':root')['text-data']).toBe('12px');
    expect(indexCss).toContain('--text-data: var(--text-data);');
    expect(indexCss).toContain('--text-data--line-height: calc(1 / 0.75);');
  });

  test.each([
    ['the SQL filter', 'TableView/FilterExpressionInput.tsx', /<input[^>]*?className=\{`([^`]*)/g, 'text-data', 1],
    ['pending values', 'PendingChanges/PendingChangesDrawer.tsx', /<div key=\{(?:column|cell\.columnName)\} className="([^"]*)/g, 'text-data-sm', 3],
    ['the command above a result', 'DocumentView/DocumentResultsView.tsx', /<code className="([^"]*)/g, 'text-data-sm', 1],
  ] as const)('sizes %s', (_name, file, element, size, count) => {
    const classes = [...componentSource(file).matchAll(element)].map((match) => match[1]!.split(' '));
    expect(classes).toHaveLength(count);
    for (const names of classes) {
      expect(names.filter((name) => /^text-(?:xs|sm|base|lg|\[|data)/.test(name))).toEqual([size]);
    }
  });

  // Virtual rows have a pixel height, so a rem length inside one would follow the interface size.
  test.each(['TableView/GridRow.tsx', 'DocumentView/DocumentResultRow.tsx'])('%s has no rem length', (file) => {
    const rem = /(?<![\w-])-?(?:[pm][xytrbl]?|gap(?:-[xy])?|[wh]|size|top|right|bottom|left|inset(?:-[xy])?|leading)-(?!0\b)\d[\d.]*(?![\w%/])|\btext-(?:xs|sm|base|lg)\b|\d+rem\b/g;
    expect(componentSource(file).match(rem) ?? []).toEqual([]);
  });
});
