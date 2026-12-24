const ENTITIES: Record<string, string> = { '&amp;': '&', '&quot;': '"', '&lt;': '<', '&gt;': '>' };

function decode(text: string): string {
  return text.replace(/&(?:amp|quot|lt|gt);/g, (entity) => ENTITIES[entity]!);
}

function tags(html: string, name: string): Record<string, string>[] {
  return [...html.matchAll(new RegExp(`<${name}\\b[^>]*>`, 'g'))].map(([tag]) =>
    Object.fromEntries([...tag.matchAll(/([\w:-]+)="([^"]*)"/g)].map(([, key, value]) => [key!, decode(value!)])),
  );
}

function isValidJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

const ENTRY_JS_BUDGET = 125_000;

export function overBudget(entryJsBytes: number): string | null {
  if (entryJsBytes <= ENTRY_JS_BUDGET) return null;
  return `the entry script is ${entryJsBytes} bytes with Brotli, over the budget of ${ENTRY_JS_BUDGET}`;
}

/** What would hurt this page in search results, most fundamental first; empty when nothing would. */
export function pageIssues(html: string, expected: { url: string; lang: string }): string[] {
  const issues: string[] = [];
  const head = html.slice(0, html.indexOf('</head>'));
  const links = tags(head, 'link');
  const metas = tags(head, 'meta');

  if (/<div id="root">\s*<\/div>/.test(html)) issues.push('the root is empty: the page was not prerendered');

  const headings = html.match(/<h1\b/g)?.length ?? 0;
  if (headings !== 1) issues.push(`expected one <h1>, found ${headings}`);

  const lang = tags(html, 'html')[0]?.lang;
  if (lang !== expected.lang) issues.push(`expected lang "${expected.lang}", found "${lang}"`);

  const canonicals = links.filter((link) => link.rel === 'canonical').map((link) => link.href);
  if (canonicals.length !== 1 || canonicals[0] !== expected.url) {
    issues.push(`expected one canonical ${expected.url}, found ${canonicals.join(', ') || 'none'}`);
  }

  const alternates = links.filter((link) => link.rel === 'alternate' && link.hreflang);
  if (alternates.length < 4) issues.push(`expected at least 4 alternate languages, found ${alternates.length}`);
  for (const { href } of alternates) {
    if (!href?.startsWith('https://')) issues.push(`alternate "${href}" is not an absolute URL`);
  }

  const jsonLd = [...head.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  if (jsonLd.length !== 1 || !isValidJson(jsonLd[0]![1]!)) issues.push('expected one JSON-LD script that parses');

  if (/fonts\.(?:googleapis|gstatic)\.com/.test(html)) issues.push('the page loads fonts from Google');
  if (!links.some((link) => link.rel === 'preload' && link.as === 'font')) issues.push('expected a font preload');

  const image = metas.find((meta) => meta.property === 'og:image')?.content;
  if (!image?.startsWith('https://')) issues.push(`expected an absolute og:image, found ${image ?? 'none'}`);

  const title = decode(head.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? '');
  if (title.length === 0 || title.length > 60) issues.push(`the title has ${title.length} characters, expected 1 to 60`);

  const description = metas.find((meta) => meta.name === 'description')?.content ?? '';
  if (description.length === 0 || description.length > 160) {
    issues.push(`the description has ${description.length} characters, expected 1 to 160`);
  }

  if (metas.some((meta) => meta.name === 'robots' && meta.content?.includes('noindex'))) {
    issues.push('the page is marked noindex');
  }

  for (const placeholder of new Set(head.match(/%[A-Z][A-Z0-9_]*%/g))) {
    issues.push(`the placeholder ${placeholder} was not replaced`);
  }

  return issues;
}
