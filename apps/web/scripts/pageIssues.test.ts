import { describe, expect, test } from 'bun:test';
import { overBudget, pageIssues } from './pageIssues';

const EXPECTED = { url: 'https://x.test/es/', lang: 'es' };

const VALID = `<!doctype html>
<html lang="es" class="dark">
  <head>
    <title>A &amp; B</title>
    <meta
      name="description"
      content="Short"
    />
    <link rel="canonical" href="https://x.test/es/" />
    <link rel="alternate" hreflang="en" href="https://x.test/" />
    <link rel="alternate" hreflang="pt-BR" href="https://x.test/pt-BR/" />
    <link rel="alternate" hreflang="es" href="https://x.test/es/" />
    <link rel="alternate" hreflang="x-default" href="https://x.test/" />
    <link rel="preload" as="font" type="font/woff2" href="/assets/mono.woff2" crossorigin />
    <meta property="og:image" content="https://x.test/og.png" />
    <script type="application/ld+json">{"@context": "https://schema.org"}</script>
  </head>
  <body><div id="root"><h1>Hi</h1><p>LIKE '%NAME%'</p></div></body>
</html>`;

function change(from: string, to: string): string {
  if (!VALID.includes(from)) throw new Error(`fixture has no ${from}`);
  return VALID.replace(from, () => to);
}

describe('pageIssues', () => {
  test('accepts a complete page', () => {
    expect(pageIssues(VALID, EXPECTED)).toEqual([]);
  });

  test('measures the title as shown, not as escaped', () => {
    expect(pageIssues(change('A &amp; B', `${'a'.repeat(59)}&amp;`), EXPECTED)).toEqual([]);
  });

  test.each([
    ['an empty root', change(`<h1>Hi</h1><p>LIKE '%NAME%'</p>`, ''), /root/],
    ['no h1', change('<h1>Hi</h1>', ''), /h1/],
    ['two h1', change('<h1>Hi</h1>', '<h1>Hi</h1><h1>Again</h1>'), /h1/],
    ['the wrong language', change('lang="es" class', 'lang="en" class'), /lang/],
    ['no canonical', change('<link rel="canonical" href="https://x.test/es/" />', ''), /canonical/],
    ['another page as canonical', change('canonical" href="https://x.test/es/"', 'canonical" href="https://x.test/"'), /canonical/],
    ['a missing alternate', change('<link rel="alternate" hreflang="en" href="https://x.test/" />', ''), /alternate/],
    ['a relative alternate', change('hreflang="en" href="https://x.test/"', 'hreflang="en" href="/"'), /alternate/],
    ['broken JSON-LD', change('{"@context"', '{@context"'), /JSON-LD/],
    ['no JSON-LD', change('application/ld+json', 'text/plain'), /JSON-LD/],
    ['a long title', change('A &amp; B', 'a'.repeat(61)), /title/],
    ['no title', change('<title>A &amp; B</title>', ''), /title/],
    ['a long description', change('Short', 'a'.repeat(161)), /description/],
    ['no description', change('content="Short"', 'content=""'), /description/],
    ['noindex', change('<title>', '<meta name="robots" content="noindex" /><title>'), /noindex/],
    [
      'fonts from Google',
      change('<title>', '<link href="https://fonts.googleapis.com/css2?family=X" rel="stylesheet" /><title>'),
      /Google/,
    ],
    ['font files from Google', change('<title>', '<link href="https://fonts.gstatic.com" rel="preconnect" /><title>'), /Google/],
    ['no font preload', change('rel="preload" as="font"', 'rel="prefetch" as="font"'), /preload/],
    ['no share image', change('property="og:image"', 'property="og:x"'), /og:image/],
    ['a relative share image', change('content="https://x.test/og.png"', 'content="/og.png"'), /og:image/],
    ['a leftover placeholder', change('<title>', '<meta property="og:url" content="%SITE_ORIGIN%/" /><title>'), /%SITE_ORIGIN%/],
  ])('reports %s', (_name, html, problem) => {
    const issues = pageIssues(html, EXPECTED);
    // An empty root also has no heading, so that case reports both.
    expect(issues.length).toBeGreaterThanOrEqual(1);
    expect(issues[0]).toMatch(problem);
  });
});

test('limits the entry script', () => {
  expect(overBudget(125_000)).toBeNull();
  expect(overBudget(125_001)).toMatch(/125001.*125000/);
});
