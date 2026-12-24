import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const components = new URL('../components/', import.meta.url);

/** `file` is relative to `components/`, with `/` on every platform. */
export function componentSource(file: string): string {
  return readFileSync(new URL(file, components), 'utf8');
}

export function componentSources(): { file: string; source: string }[] {
  const files = readdirSync(fileURLToPath(components), { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.tsx?$/.test(file))
    .map((file) => file.replaceAll('\\', '/'))
    .sort();
  if (files.length < 50) throw new Error(`found only ${files.length} component files`);
  return files.map((file) => ({ file, source: componentSource(file) }));
}
