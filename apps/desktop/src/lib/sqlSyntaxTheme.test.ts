import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { tags as t } from '@lezer/highlight';
import { contrast, type Oklch } from './appearance/color';
import { documentHighlightStyle, sqlHighlightStyle, SYNTAX_RULES } from './sqlSyntaxTheme';

const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8');

const TOKENS = [
  'keyword',
  'string',
  'constant',
  'function',
  'type',
  'operator',
  'punctuation',
  'comment',
] as const;

function themeVars(selector: ':root' | '.dark'): Record<string, Oklch> {
  const pattern = new RegExp(`${selector.replace('.', '\\.')}\\s*\\{([^}]*)\\}`);
  const block = css.match(pattern)?.[1] ?? '';
  const vars: Record<string, Oklch> = {};
  for (const m of block.matchAll(/--([\w-]+):\s*oklch\(([\d.]+)\s+([\d.]+)\s+([\d.]+)\)/g)) {
    vars[m[1]] = { l: Number(m[2]), c: Number(m[3]), h: Number(m[4]) };
  }
  return vars;
}

describe.each([':root', '.dark'] as const)('SQL syntax palette in %s', (selector) => {
  const vars = themeVars(selector);

  test('defines every token colour', () => {
    for (const token of TOKENS) expect(vars[`syntax-${token}`]).toBeDefined();
  });

  test('is readable against the editor background (WCAG AA)', () => {
    for (const token of TOKENS) {
      const ratio = contrast(vars[`syntax-${token}`], vars.background);
      expect(`${token} ${ratio >= 4.5 ? 'ok' : ratio.toFixed(2)}`).toBe(`${token} ok`);
    }
  });

  test('keeps plain text above the contrast of any syntax colour for identifiers', () => {
    expect(contrast(vars.foreground, vars.background)).toBeGreaterThanOrEqual(7);
  });

  test('never uses purple or violet', () => {
    for (const token of TOKENS) {
      const { c, h } = vars[`syntax-${token}`];
      const purple = c > 0.04 && h >= 285 && h <= 345;
      expect(`${token} ${purple ? 'purple' : 'ok'}`).toBe(`${token} ok`);
    }
  });

  test('keeps the main token families visually distinct', () => {
    const families = ['keyword', 'string', 'constant', 'function', 'type'] as const;
    for (const [i, x] of families.entries()) {
      for (const y of families.slice(i + 1)) {
        const a = vars[`syntax-${x}`].h;
        const b = vars[`syntax-${y}`].h;
        const gap = Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
        expect(`${x}/${y} ${gap >= 25 ? 'ok' : gap.toFixed(0)}`).toBe(`${x}/${y} ok`);
      }
    }
  });
});

describe('sqlHighlightStyle', () => {
  test('only references colours that exist in both themes', () => {
    const used = new Set(
      sqlHighlightStyle.specs
        .map((spec) => /var\((--syntax-[\w-]+)\)/.exec(String(spec.color))?.[1])
        .filter((name): name is string => !!name)
    );
    expect(used.size).toBeGreaterThanOrEqual(TOKENS.length);
    for (const selector of [':root', '.dark'] as const) {
      const vars = themeVars(selector);
      for (const name of used) expect(`${name} ${vars[name.slice(2)] ? 'ok' : 'missing'}`).toBe(`${name} ok`);
    }
  });
});

describe('highlight styles', () => {
  test('sqlHighlightStyle rules unchanged', () => {
    expect(SYNTAX_RULES.map((rule) => rule.tag)).toEqual([
      t.keyword,
      [t.string, t.special(t.string)],
      [t.number, t.bool, t.null],
      t.standard(t.name),
      t.typeName,
      t.operator,
      [t.punctuation, t.paren, t.squareBracket, t.brace],
      [t.lineComment, t.blockComment],
      t.invalid,
    ]);
    expect(sqlHighlightStyle.specs).toEqual(SYNTAX_RULES);
  });

  test('documentHighlightStyle extends the SQL rules for shell syntax', () => {
    expect(documentHighlightStyle.specs.slice(0, SYNTAX_RULES.length)).toEqual(SYNTAX_RULES);
    const extra = documentHighlightStyle.specs.slice(SYNTAX_RULES.length);
    expect(extra.map((rule) => [rule.tag, rule.color])).toEqual([
      [t.propertyName, 'var(--syntax-type)'],
      [[t.function(t.variableName), t.function(t.propertyName)], 'var(--syntax-function)'],
      [t.regexp, 'var(--syntax-string)'],
      [t.definition(t.variableName), 'var(--syntax-function)'],
    ]);
  });
});
