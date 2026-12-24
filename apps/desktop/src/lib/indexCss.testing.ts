import { readFileSync } from 'node:fs';

export const indexCss = readFileSync(new URL('../index.css', import.meta.url), 'utf8');

/** The body of the first rule whose selector is exactly `selector`. */
export function cssBlock(selector: string): string {
  const literal = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const block = indexCss.match(new RegExp(`^${literal}\\s*\\{([^}]*)\\}`, 'm'))?.[1];
  if (block === undefined) throw new Error(`index.css has no ${selector} rule`);
  return block;
}

export function cssVariables(selector: string): Record<string, string> {
  return Object.fromEntries([...cssBlock(selector).matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!]));
}
