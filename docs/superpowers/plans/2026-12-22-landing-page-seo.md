# Landing Page SEO Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Serve the landing page as complete, correct, fast HTML in three languages, with content that answers what developers search for and the means to measure it.

**Architecture:** `vite build` keeps emitting one HTML file per locale through `vite/localizedPages.ts`, which owns everything in `<head>`. A Bun script then renders `<App />` into each file, writes `robots.txt` and `sitemap.xml`, and fails the build if a page breaks an SEO rule. The browser hydrates that HTML.

**Tech Stack:** React 19 (`react-dom/server`, `hydrateRoot`), Vite 6, Tailwind 4, Bun 1.3, `@fontsource-variable/*`, `@vercel/analytics`, Vercel static hosting.

**Spec:** `docs/superpowers/specs/2026-12-22-landing-page-seo-design.md`

## Global Constraints

- Branch from `origin/main` (v0.1.32 or later) in a worktree. The checkout on `feat/editor-find-panel` is 88 commits behind and has uncommitted work: leave it alone. Copy the spec and this plan into the worktree.
- Production origin: `https://bizzidb.vercel.app`. Pages: `/`, `/pt-BR/`, `/es/`.
- Titles are at most 60 characters, descriptions at most 160, in every locale.
- Never add `aggregateRating`, `review`, `FAQPage`, user counts, or testimonials. `Testimonials.tsx` stays unwired.
- Every visible string lives in `apps/web/src/locales/{en,pt-BR,es}`. Translations follow `docs/localization.md` and its glossary. The site tests' `BANNED` words stay banned.
- `vite.config.ts` and what it imports must not import values from `@db/i18n` (Node cannot resolve it). Types are fine.
- Keep the current look: same colors, type scale, spacing and section rhythm.
- Comments follow `.claude/rules/comments.md`. No `CHANGELOG.md` entry: it is for users of the app.
- Commits are signed off by the repository hook and carry no attribution lines.
- Unless a step says otherwise, run commands from `apps/web`.

## Review Focus

1. A Windows or Linux visitor, or one with a cached release: hydration must not mismatch or blank the page (Task 1).
2. A Portuguese or Spanish browser opening `/`: goes to its language without a flash of English; a stored choice of English wins; blocked storage does not throw (Task 3).
3. Translated copy or markup containing `$&` or `</script>`: inserted verbatim, never interpreted (Tasks 1 and 2).
4. A visitor with JavaScript off or failed: reads the page, opens FAQ answers, follows downloads (Tasks 1 and 4).
5. A phone or a 1024 px window: no sideways scroll, including the comparison table (Tasks 4 and 5).

---

### Task 1: Prerender every locale and hydrate it

**Files:**
- Create: `src/prerender.tsx`, `src/prerender.test.ts`, `scripts/prerender.ts`, `src/lib/usePreferredPlatform.ts`
- Modify: `src/main.tsx`, `src/lib/useLatestRelease.ts`, `src/components/DownloadButtons.tsx`, `src/components/layout/Footer.tsx`, `package.json`

**Interfaces:**
- Produces: `renderApp(locale: Locale): string`; `injectApp(html: string, markup: string): string`; `usePreferredPlatform(): DownloadPlatformId`; `scripts/prerender.ts`, which later tasks extend.

- [ ] **Step 1: Write the failing tests** in `src/prerender.test.ts`

```ts
const SHELL = '<body><div id="root"></div></body>';

test.each(['en', 'pt-BR', 'es'] as const)('renders the full page in %s', (locale) => {
  const { t } = translatorFor(locale);
  const html = renderApp(locale);
  expect(html.match(/<h1/g)).toHaveLength(1);
  for (const key of ['databases.title', 'features.title', 'architecture.title', 'faq.title'] as const) {
    expect(html).toContain(escapeText(t(key)));
  }
});

test('server HTML ignores browser state, so hydration matches', () => {
  const plain = renderApp('en');
  const cached = { at: Date.now(), release: { version: '99.0.0', publishedAt: null, live: true } };
  withGlobals({
    navigator: { userAgent: 'Windows NT 10.0' },
    sessionStorage: { getItem: () => JSON.stringify(cached), setItem() {} },
  }, () => expect(renderApp('en')).toBe(plain));
});

test('injects markup verbatim', () => {
  expect(injectApp(SHELL, "<p>$& $' $$</p>")).toBe(`<body><div id="root"><p>$& $' $$</p></div></body>`);
});

test('refuses a shell without an empty root', () => {
  expect(() => injectApp('<body></body>', 'x')).toThrow('root');
});
```

`escapeText` and `withGlobals` (set, run, restore in `finally`) are local test helpers.

- [ ] **Step 2: Run** `bun test src/prerender.test.ts`. Expected: FAIL, module not found.

- [ ] **Step 3: Make the first render independent of the browser**
  - `useLatestRelease`: initial state is always `FALLBACK`. The effect uses `readCache()` first and fetches only when it is null.
  - `usePreferredPlatform`: `useSyncExternalStore` with a no-op subscribe, `detectPreferredPlatform(navigator.userAgent)` in the browser and `'macos'` as the server snapshot. `DownloadButtons` uses it in place of its `useMemo`.
  - `Footer`: put the year in its own `<span suppressHydrationWarning>`. A page built in December and opened in January differs.

- [ ] **Step 4: Implement `src/prerender.tsx`.** `renderApp` is `renderToString` over `<I18nProvider locale><App /></I18nProvider>`. `injectApp` splits on `<div id="root"></div>` and throws unless it occurs exactly once.

- [ ] **Step 5: Implement `scripts/prerender.ts`.** For `dist/index.html`, `dist/pt-BR/index.html` and `dist/es/index.html`: read, `injectApp`, write. Any error exits non-zero. Change `build` to `tsc --noEmit && vite build && NODE_ENV=production bun scripts/prerender.ts`.

- [ ] **Step 6: Hydrate.** In `main.tsx`, use `hydrateRoot` when `#root` has child nodes, else `createRoot`: `vite dev` still serves an empty root.

- [ ] **Step 7: Run** `bun test && bun run build && grep -c '<h1' dist/index.html dist/pt-BR/index.html dist/es/index.html`. Expected: tests pass, each file reports at least 1.

- [ ] **Step 8: Check hydration in a browser.** Add a `web-preview` entry (`bun run preview`, port 4173) to `.claude/launch.json` if missing. Open all three pages, then `/` once with a Windows user agent. Expected: no console errors, the Windows button is highlighted, showcase tabs respond. With JavaScript disabled the text is readable.

- [ ] **Step 9: Commit** `feat(web): serve prerendered HTML in every language`

---

### Task 2: Correct metadata, structured data, sitemap and robots

**Files:**
- Create: `src/lib/origin.ts`, `scripts/seoFiles.ts`, `scripts/seoFiles.test.ts`, `scripts/pageIssues.ts`, `scripts/pageIssues.test.ts`, `public/404.html`, `vercel.json`
- Modify: `index.html`, `vite.config.ts`, `vite/localizedPages.ts`, `vite/localizedPages.test.ts`, `src/locales/{en,pt-BR,es}/meta.ts`, `src/lib/site.test.ts`, `scripts/prerender.ts`; and from the repository root `AGENTS.md`, `docs/adding-a-language.md`
- Delete: `public/robots.txt`, `public/sitemap.xml`

**Interfaces:**
- Consumes: `scripts/prerender.ts` (Task 1).
- Produces: `SITE_ORIGIN: string` (no trailing slash); `PATHS: Record<Locale, string>` exported from `localizedPages.ts`; `robotsTxt(origin: string): string`; `sitemapXml(origin: string, lastmod: string): string`; `pageIssues(html: string, expected: { url: string; lang: string }): string[]`.

- [ ] **Step 1: Set the titles and descriptions**

| Locale | Title | Description |
|---|---|---|
| en | `Bizzi DB: Free Postgres, MySQL, SQL Server & MongoDB Client` | `Free, open-source database client for PostgreSQL, MySQL, SQL Server, MongoDB and Supabase on macOS, Windows and Linux. Rust core, not Electron.` |
| pt-BR | `Bizzi DB: cliente grátis de Postgres, MySQL e SQL Server` | `Cliente de banco de dados grátis e open source para PostgreSQL, MySQL, SQL Server, MongoDB e Supabase no macOS, Windows e Linux. Núcleo em Rust.` |
| es | `Bizzi DB: cliente gratis de Postgres, MySQL y SQL Server` | `Cliente de bases de datos gratis y open source para PostgreSQL, MySQL, SQL Server, MongoDB y Supabase en macOS, Windows y Linux. Núcleo en Rust.` |

  In `site.test.ts`, the length test now requires `Postgres`, `MySQL`, `SQL Server` and `/client/i` in the title, and all five engines plus `open source` or `open-source` in the description. Copy the English strings into every place `index.html` repeats them.

- [ ] **Step 2: Write the failing head tests** in `localizedPages.test.ts`

```ts
test.each([['en', enMeta, '/'], ['pt-BR', ptBRMeta, '/pt-BR/'], ['es', esMeta, '/es/']] as const)(
  'gives %s its own canonical and og:url', (locale, meta, path) => {
    const html = localizedHtml(source, locale, meta, ORIGIN);
    expect(html.match(/rel="canonical"/g)).toHaveLength(1);
    expect(html).toContain(`<link rel="canonical" href="${ORIGIN}${path}" />`);
    expect(html).toContain(`<meta property="og:url" content="${ORIGIN}${path}" />`);
  });

test('describes the site and the app in one JSON-LD graph', () => {
  const graph = jsonLd(localizedHtml(source, 'es', esMeta, ORIGIN))['@graph'];
  const site = graph.find((n) => n['@type'] === 'WebSite');
  const app = graph.find((n) => n['@type'] === 'SoftwareApplication');
  expect(site).toMatchObject({ name: 'Bizzi DB', alternateName: 'BizziDB', url: `${ORIGIN}/` });
  expect(app).toMatchObject({
    url: `${ORIGIN}/`, description: esMeta.description, license: 'https://opensource.org/license/mit',
    sameAs: ['https://github.com/MiguelBizzi/bizzi-db'], isAccessibleForFree: true,
  });
  expect(JSON.stringify(graph)).not.toMatch(/aggregateRating|"review"|FAQPage/);
});
```

  Extend the existing "unusual text" test with a description containing `</script>`: the page still has one JSON-LD script, it parses, and the description round-trips. Write `<` as `\u003c` in the JSON to get there.

  `jsonLd` extracts and parses the script. Update the existing "differs only by the alternate links" test to also allow the canonical, `og:url` and `og:locale` lines, and the existing JSON-LD assertions to read the graph. Add `og:locale` (`en_US`, `pt_BR`, `es_419`) to the first test.

- [ ] **Step 3: Write the failing file tests**

```ts
// seoFiles.test.ts
const xml = sitemapXml('https://x.test', '2026-12-22');
expect([...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]))
  .toEqual(['https://x.test/', 'https://x.test/pt-BR/', 'https://x.test/es/']);
expect(xml.match(/<lastmod>2026-12-22<\/lastmod>/g)).toHaveLength(3);
expect(xml.match(/hreflang="x-default" href="https:\/\/x\.test\/"/g)).toHaveLength(3);
expect(xml).not.toMatch(/changefreq|priority|(href="|<loc>)\//);
expect(robotsTxt('https://x.test')).toBe('User-agent: *\nAllow: /\n\nSitemap: https://x.test/sitemap.xml\n');
```

  `pageIssues.test.ts`: a minimal valid page returns `[]`. One test per rule changes that page and expects one issue naming the problem: empty root, zero or two `<h1>`, `lang` differs from expected, canonical missing or not `expected.url`, fewer than four alternates, any relative alternate, JSON-LD that does not parse, title over 60, description over 160, `noindex` present, or a leftover `%NAME%` placeholder.

- [ ] **Step 4: Run** `bun test`. Expected: the new tests fail.

- [ ] **Step 5: Implement**
  - `origin.ts`: `export const SITE_ORIGIN = 'https://bizzidb.vercel.app';`. In `vite.config.ts`, remove the environment variable and `missingOriginWarning`.
  - `index.html`: turn the JSON-LD into an `@graph` of `WebSite` and `SoftwareApplication`, keeping the existing app fields and adding `author` (`Person`, `MiguelBizzi`, `https://github.com/MiguelBizzi`). Write absolute URLs as `%SITE_ORIGIN%/…`; `localizedHtml` replaces the placeholder with its `origin` argument.
  - `localizedHtml` inserts the canonical, `og:url` and `og:locale` beside the alternates, with the existing split/join replacement.
  - `scripts/prerender.ts` writes `dist/robots.txt` and `dist/sitemap.xml`. `lastmod` is `CHANGELOG[0].date`, because the page content changes with each release. It then runs `pageIssues` on each page and exits 1 listing every issue.
  - `public/404.html`: self-contained, inline CSS in the brand colors, `noindex`, "Page not found" and a link to `/`.
  - `vercel.json`: `"trailingSlash": true`; `/assets/(.*)` gets `Cache-Control: public, max-age=31536000, immutable`; every path gets `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin`.
  - `AGENTS.md` and `docs/adding-a-language.md`: replace the `SITE_ORIGIN` variable and static sitemap instructions with the constant and the generated file.

- [ ] **Step 6: Run** `bun test && bun run build && cat dist/robots.txt dist/sitemap.xml`. Expected: pass, absolute URLs only.

- [ ] **Step 7: Prove the gate works.** Temporarily delete the canonical insertion and run `bun run build`. Expected: exit 1 naming the canonical. Restore it.

- [ ] **Step 8: Commit** `feat(web): add canonical URLs, a valid sitemap and richer structured data`

---

### Task 3: Redirect by language before first paint

**Files:**
- Create: `vite/redirectScript.ts`, `vite/redirectScript.test.ts`
- Modify: `vite/localizedPages.ts`

**Interfaces:**
- Consumes: `rootRedirect` from `src/lib/localeRoute.ts` (test only, as the reference behavior).
- Produces: `REDIRECT_SCRIPT: string`, plain JavaScript without tags.

- [ ] **Step 1: Write the failing test.** Run the script with `node:vm` against fake `location`, `navigator` and `localStorage`, and compare the URL passed to `location.replace` with `rootRedirect` for every combination of: path `/`, `/es/`; stored `null`, `en`, `pt-BR`, `es`, `xx`; languages `[]`, `['en-US']`, `['pt-PT']`, `['es-MX','en']`, `['fr','es']`. Three more cases: `?a=1#faq` is kept; a throwing `localStorage` falls back to `navigator.languages`; the script contains `LOCALE_STORAGE_KEY`'s value.

- [ ] **Step 2: Run** `bun test vite/redirectScript.test.ts`. Expected: FAIL, module not found.

- [ ] **Step 3: Implement.** The storage key and paths are literals because this file is loaded by Node; the test keeps them in sync. `localizedPages` inserts the script as the first child of `<head>` on the English page only. Keep the redirect in `main.tsx`: `vite dev` has no head script.

- [ ] **Step 4: Run** `bun test && bun run build`. In the preview, open `/` with a `pt-BR` browser language. Expected: lands on `/pt-BR/` with no English frame. Googlebot sends `en-US`, so it stays on `/`.

- [ ] **Step 5: Commit** `fix(web): choose the language before the page paints`

---

### Task 4: Make existing content complete, true and readable

**Files:**
- Modify: `src/components/sections/{Faq,Showcase}.tsx`, `src/components/layout/{Header,Footer}.tsx`, `src/lib/content.ts`, `src/lib/site.test.ts`, `src/locales/{en,pt-BR,es}/{hero,faq,features,nav,cta}.ts`
- Test: `src/prerender.test.ts`

**Interfaces:**
- Consumes: `renderApp`, `faq(t): FaqItem[]`.
- Produces: `faq(t)` returns ten items; the first six keep their order, because existing tests index them. `LICENSE_URL` in `site.ts` is `${REPO_URL}/blob/main/LICENSE`.

- [ ] **Step 1: Write the failing tests**

```ts
test.each(LOCALES)('every FAQ answer is in the HTML in %s', (locale) => {
  const html = renderApp(locale);
  const items = faq(translatorFor(locale).t);
  expect(items).toHaveLength(10);
  for (const { a } of items) expect(html).toContain(escapeText(a));
});

test('says it is open source and links the license', () => {
  const html = renderApp('en');
  expect(html).toContain('open-source');
  expect(html).toContain('href="https://github.com/MiguelBizzi/bizzi-db/blob/main/LICENSE"');
});

test('does not claim update checks are only manual', () => {
  expect(faq(translatorFor('en').t)[2]!.a).toContain('on launch and every six hours');
});
```

- [ ] **Step 2: Run** `bun test`. Expected: the three fail.

- [ ] **Step 3: Update the copy.** English is exact; translate each into pt-BR and es.

| Key | English |
|---|---|
| `hero.subtitle` | A free, open-source workspace for PostgreSQL, MySQL, SQL Server, MongoDB, and Supabase. Rust runs the session. Tauri keeps the shell light. Fast to open, fast to query. |
| `features.title` | Browse, query, and design your database |
| `faq.offline.a`, last sentence | The app checks GitHub Releases for updates on launch and every six hours, and stays quiet when there is no connection. |
| `faq.openSource.q` | Is Bizzi DB free and open source? |
| `faq.openSource.a` | Yes. It is released under the MIT license and the source is on GitHub. Every feature is in the free download. There is no paid edition, account, or trial. |
| `faq.production.q` | Is it safe to use on a production database? |
| `faq.production.a` | Edits in the grid and changes to existing tables wait in Pending Changes, where you review them before you apply. Statements you run yourself in the SQL editor execute as written, as in any client. For extra safety, connect with a read-only database user. |
| `faq.supabase.q` | Can I connect to Supabase from a desktop app? |
| `faq.supabase.a` | Yes. Choose Supabase and paste the session pooler or direct connection string from your project. You can browse tables, run SQL, and manage row level security policies. Edge Functions, API keys, and file uploads stay in the Supabase dashboard. |
| `faq.atlas.q` | Does it work with MongoDB Atlas? |
| `faq.atlas.a` | Yes. Paste the mongodb+srv connection string from Atlas. You can browse and edit documents, run shell commands, manage indexes and validation rules, and export to JSON, NDJSON, or CSV. |
| `nav.license` | MIT License |

  Before committing, check each new claim against the code and correct the copy, not the test: update interval in `apps/desktop/src/lib/appUpdate.ts`, staging in `lib/schemaQueue.ts` and `lib/pendingChanges.ts`, Supabase and MongoDB cards in `locales/en/databases.ts`.

- [ ] **Step 4: Update the components**
  - `Faq`: replace the state and buttons with `<details name="faq">`, the first one open, each question an `<h3>` inside `<summary>`. Keep the look, with `group-open:` for the chevron and color. Answers then work without JavaScript and open from find-in-page.
  - `Showcase`: the kicker becomes a `<span>` and "The same workspace as the desktop app" becomes the `<h2>`, same classes.
  - `Header`: the nav shows from `xl` in every locale; at 1024 px it is wider than the window.
  - `Footer`: add the license link.

- [ ] **Step 5: Run** `bun test && bun run build`. In the preview, evaluate `document.documentElement.scrollWidth <= innerWidth` at 375, 768, 1024 and 1280 px in all three locales. Expected: `true` everywhere.

- [ ] **Step 6: Commit** `feat(web): answer more questions and show every FAQ answer without a script`

---

### Task 5: Help visitors decide: "Is Bizzi DB right for you?"

**Files:**
- Create: `src/components/sections/Compare.tsx`, `src/locales/{en,pt-BR,es}/compare.ts`
- Modify: `src/App.tsx` (between `Features` and `Architecture`), `src/lib/content.ts`, `src/locales/{en,pt-BR,es}/index.ts`, `src/lib/site.test.ts`, `src/prerender.test.ts`

**Interfaces:**
- Produces: `type ComparedClient = { name: string; url: string; price: string; license: string; runtime: string; engines: string }`; `comparedClients(t): ComparedClient[]`; `fit(t): { good: string[]; notYet: string[] }`; `COMPARISON_CHECKED = '2026-12-22'`.

- [ ] **Step 1: Write the failing tests.** In `site.test.ts`: names equal `['Bizzi DB', 'DBeaver Community', 'TablePlus', 'Beekeeper Studio Community', 'pgAdmin 4']`; every `url` starts with `https://`; `fit(t).notYet` has at least three items; add both lists to `publishedCopy()`. In `prerender.test.ts`, for every locale: the page has one `<table>`, five `<th scope="row">`, and `<time dateTime="2026-12-22">`.

- [ ] **Step 2: Run** `bun test`. Expected: FAIL.

- [ ] **Step 3: Add the copy.** Heading: "Is Bizzi DB right for you?" Kicker: "How it compares".

  **A good fit if you**
  - Work across PostgreSQL, MySQL, SQL Server, MongoDB, or Supabase and want one app for all of them.
  - Want to review the SQL behind an edit before it reaches the database.
  - Prefer a small keyboard-driven app with no account and no paid tier.

  **Look elsewhere if you**
  - Need an engine that is not on that list.
  - Sign in to SQL Server with Windows or Microsoft Entra accounts. Bizzi DB supports SQL logins only.
  - Need shared team workspaces or cloud sync. Everything stays on your machine.
  - Run Linux on ARM. The Linux builds are x86_64 only.

| Client (link) | Price | License | Built with | Supported here |
|---|---|---|---|---|
| Bizzi DB (`REPO_URL`) | Free | MIT | Rust, system WebView | PostgreSQL, MySQL, SQL Server, MongoDB, Supabase |
| DBeaver Community (`https://dbeaver.io/`) | Free; paid PRO edition | Apache 2.0 | Java | PostgreSQL, MySQL, SQL Server. MongoDB in PRO |
| TablePlus (`https://tableplus.com/`) | Free with limits; paid license | Commercial | Native | PostgreSQL, MySQL, SQL Server, MongoDB |
| Beekeeper Studio Community (`https://www.beekeeperstudio.io/`) | Free; paid editions | GPLv3 | Electron | PostgreSQL, MySQL, SQL Server. MongoDB in paid editions |
| pgAdmin 4 (`https://www.pgadmin.org/`) | Free | PostgreSQL License | Python, desktop or server | PostgreSQL |

  Note under the table: "Only the engines Bizzi DB supports are listed; some of these clients support many more. Supabase runs on PostgreSQL, so any PostgreSQL client can connect to it. Checked on {date} against each project's website."

- [ ] **Step 4: Recheck each cell** on the linked sites, since editions change. TablePlus's pages did not state a license, so confirm "Commercial" in its terms or write "Paid license". Set `COMPARISON_CHECKED` to the day of the check and use it in the tests.

- [ ] **Step 5: Implement `Compare.tsx`** with the `Architecture` section's spacing and heading classes. Two lists side by side from `md`, then a real `<table>` with `<caption className="sr-only">`, column and row header scopes, inside an `overflow-x-auto` region that is focusable and labelled. Links to other clients are plain links without `nofollow`.

- [ ] **Step 6: Run** `bun test && bun run build`, then repeat Task 4's width check. Look at the section at 375 and 1280 px in each locale. Expected: only the table scrolls sideways.

- [ ] **Step 7: Commit** `feat(web): add an honest comparison with other database clients`

---

### Task 6: Fast first paint and a share image

**Files:**
- Modify: `index.html`, `src/index.css`, `package.json`, `vite/localizedPages.ts`, `scripts/pageIssues.ts` and its test, `scripts/prerender.ts`; from the repository root `assets/brand/generate.mjs`, `bun.lock`
- Create: `public/og.png`, `assets/brand/svg/og-image.svg` (at the repository root)

**Interfaces:**
- Consumes: `pageIssues`, `%SITE_ORIGIN%` (Task 2).
- Produces: `overBudget(entryJsBytes: number): string | null`, null at or below 125,000 bytes of Brotli.

- [ ] **Step 1: Write the failing tests.** `pageIssues` reports: any `fonts.googleapis.com` or `fonts.gstatic.com`; no `<link rel="preload" as="font"`; `og:image` missing or relative. `overBudget(125_000)` is null and `overBudget(125_001)` names both numbers. (The entry script is 110,502 bytes today.)

- [ ] **Step 2: Run** `bun test`. Expected: FAIL.

- [ ] **Step 3: Self-host the fonts.** Add `@fontsource-variable/geist-mono` and `@fontsource-variable/jetbrains-mono`, import both in `index.css`, set `--font-sans` and `--font-mono` to start with `Geist Mono Variable` and `JetBrains Mono Variable`, and remove the three Google Fonts links. `localizedPages` finds the emitted Latin Geist Mono `.woff2` in the bundle and adds a `preload` with `type="font/woff2"` and `crossorigin`. It throws when the file is missing.

- [ ] **Step 4: Draw the share image** in `generate.mjs`, 1200×630 on `COLOR.ink`: the existing on-dark horizontal lockup, "The free, open-source database client" in cream, and the five engine names in amber beneath, everything at least 80 px from the edges. Text is outlined with `opentype` like the lockup. Run the generator and commit only the two new files plus the script; revert any other regenerated asset.

- [ ] **Step 5: Add the tags** to `index.html`: `og:image` as `%SITE_ORIGIN%/og.png`, `og:image:width` 1200, `og:image:height` 630, `og:image:alt`, `og:site_name` `Bizzi DB`, `twitter:card` `summary_large_image`, and `image` in the JSON-LD app node.

- [ ] **Step 6: Enforce the budget** in `scripts/prerender.ts`, using `node:zlib` Brotli on the entry script.

- [ ] **Step 7: Run** `bun test && bun run build`. In the preview, check the network list has no Google request and compare a screenshot of each section with the live site. Expected: same typeface and layout.

- [ ] **Step 8: Commit** `perf(web): host the fonts and add a share image`

---

### Task 7: Measurement and the operating guide

**Files:**
- Create: `docs/seo.md` (repository root)
- Modify: `src/main.tsx`, `src/lib/origin.ts`, `vite/localizedPages.ts` and its test, `src/components/layout/Footer.tsx`, `src/locales/{en,pt-BR,es}/nav.ts`, `package.json`; from the repository root `README.md`

**Interfaces:**
- Produces: `GOOGLE_SITE_VERIFICATION: string` in `origin.ts`, empty until the owner supplies it; `localizedHtml` takes it as an optional fifth argument.

- [ ] **Step 1: Write the failing tests.** With a token, the HTML has one `<meta name="google-site-verification" content="abc" />`; with an empty string it has none. The prerendered footer contains `t('nav.privacy')` in every locale.

- [ ] **Step 2: Run** `bun test`. Expected: FAIL.

- [ ] **Step 3: Implement.** Add `@vercel/analytics` and call `inject()` once in `main.tsx`, only when `import.meta.env.PROD` and the page is not redirecting. `nav.privacy`: "This website counts visits without cookies. The app itself has no telemetry." Confirm "without cookies" in Vercel's Web Analytics privacy documentation first; if it is not stated there, write "This website counts visits anonymously" only if that is, and otherwise stop and ask.

- [ ] **Step 4: Write `docs/seo.md`** with these sections:
  - **How it works:** one paragraph, and the files that own the head, body, sitemap and build checks.
  - **Queries and the section that answers them:**

    | Intent | Examples | Answered by |
    |---|---|---|
    | Brand | bizzi db | Title, `WebSite` markup |
    | Category | free database client, open source sql client, database gui for mac / linux / windows | Title, hero, downloads |
    | Engine | postgres gui, mysql client, sql server client for mac, mongodb gui, supabase desktop client | Databases, FAQ |
    | Alternative | dbeaver alternative, tableplus alternative free, pgadmin alternative | Comparison |
    | Capability | database client with ssh tunnel, erd from postgres database, tauri database client | Features, architecture |

  - **Baseline:** date, indexed pages, impressions, clicks, average position per intent, mobile Core Web Vitals, visitors, downloads per release from `gh api repos/MiguelBizzi/bizzi-db/releases`. Fill in what is available now; write "not yet available" for the rest.
  - **Monthly review, 30 minutes:** Search Console queries with impressions and few clicks (improve title or description); positions 8 to 20 (improve the answering section); queries nothing answers (candidate page); indexing and Core Web Vitals reports; analytics referrers, countries and locale pages; downloads. Save the numbers, since Hobby keeps one month. Record each change with its date and judge it after four weeks.
  - **Every quarter:** recheck the comparison table.
  - **Changing the domain:** update `SITE_ORIGIN`, permanently redirect the old host, use Search Console's change of address, resubmit the sitemap.
  - **Earning links:** AlternativeTo, awesome-tauri, awesome-postgres, awesome-mysql, awesome-mongodb, Product Hunt, Show HN, a technical article on the Rust and Tauri design. Read each list's rules, submit once, disclose authorship, never buy or trade links.
  - **Next:** engine and alternative pages, only for queries with impressions and only with content of their own; a real app screenshot.

- [ ] **Step 5: Link the site** from the README's top link row as `Website`.

- [ ] **Step 6: Run** `bun test && bun run build`, then `bun run test` at the root. Expected: pass.

- [ ] **Step 7: Commit** `feat(web): measure visits and document how to improve search`

---

### Task 8: Verify on a deployment, then launch

**Files:** `docs/seo.md` (baseline numbers).

- [ ] **Step 1: Open the pull request** once the owner approves pushing, and use its Vercel preview URL as `$U`.

- [ ] **Step 2: Check what crawlers receive**

```bash
for p in / /pt-BR/ /es/; do curl -s "$U$p" | grep -oE '<h1|rel="canonical" href="[^"]+"' ; done
```
```bash
curl -sI "$U/pt-BR" | grep -iE '^(HTTP|location)'; curl -s -o /dev/null -w '%{http_code}\n' "$U/nope"; curl -sI "$U$(curl -s $U/ | grep -oE '/assets/[^"]+\.js' | head -1)" | grep -i cache-control
```

  Expected: an `<h1>` and a production canonical per page; `/pt-BR` redirects permanently to `/pt-BR/`; 404; `immutable`. If the redirect or cache header is missing, Vercel's root directory is not `apps/web`: move `vercel.json` to the repository root and add it to the web rule in `.github/scripts/changed-areas.sh`, with a case in its test. A preview protected by Vercel login answers 401 to all of these: ask the owner for access, or run them right after the merge.

- [ ] **Step 3: Run Lighthouse** (mobile) on the three pages. Expected: SEO and Accessibility 100, Performance 95 or more, LCP under 2.5 s, CLS under 0.1. Fix what falls short; report any score not reached. Vercel adds `noindex` to previews, so SEO may only reach 100 in production.

- [ ] **Step 4: Validate the JSON-LD** in the Schema Markup Validator. Expected: no errors. The Rich Results Test will report a missing rating: expected, do not "fix" it.

- [ ] **Step 5: Owner steps.** These use the owner's accounts, so ask for them; do not do them:
  1. Enable Web Analytics on the Vercel project before the merge.
  2. Add `https://bizzidb.vercel.app/` to Search Console as a URL-prefix property and send the HTML tag token. Set `GOOGLE_SITE_VERIFICATION`, deploy, then verify.
  3. Submit `sitemap.xml` and request indexing for the three pages. Import the property into Bing Webmaster Tools.
  4. Approve the GitHub description and topics:

```bash
gh repo edit MiguelBizzi/bizzi-db --description "Free, open-source database client for PostgreSQL, MySQL, SQL Server, MongoDB and Supabase. Built with Rust and Tauri." --add-topic database-client,sql-client,database-gui,postgresql,mysql,sql-server,mongodb,supabase,tauri,rust
```

- [ ] **Step 6: After the merge**, rerun Steps 2 and 3 on production, record the baseline in `docs/seo.md`, and commit `docs: record the search baseline`.
