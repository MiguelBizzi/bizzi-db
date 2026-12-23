# Search guide for the landing page

How people find Bizzi DB through search, what the site does about it, and how to improve it with evidence.

## How it works

`vite build` writes one HTML file per language, then `apps/web/scripts/prerender.ts` renders the whole page into each one, so crawlers read the text without running JavaScript. The build fails when a page breaks a search rule.

| What | File |
|---|---|
| Titles and descriptions | `apps/web/src/locales/<locale>/meta.ts` (English is repeated in `apps/web/index.html`) |
| Canonical, language links, Open Graph, structured data | `apps/web/index.html`, `apps/web/vite/localizedPages.ts` |
| Language redirect on `/` | `apps/web/vite/redirectScript.ts` |
| Production address and Search Console token | `apps/web/src/lib/origin.ts` |
| `robots.txt` and `sitemap.xml` | `apps/web/scripts/seoFiles.ts` |
| Build checks and the script size budget | `apps/web/scripts/pageIssues.ts` |
| Share image | `ogImageSvg` in `assets/brand/generate.mjs` |

Never add ratings, reviews, user counts or testimonials that are not real. Search engines penalise them, and so do developers.

## Queries and the section that answers them

| Intent | Examples | Answered by |
|---|---|---|
| Brand | bizzi db | Title, `WebSite` markup |
| Category | free database client, open source sql client, database gui for mac / linux / windows | Title, hero, downloads |
| Engine | postgres gui, mysql client, sql server client for mac, mongodb gui, supabase desktop client | Databases, FAQ |
| Alternative | dbeaver alternative, tableplus alternative free, pgadmin alternative | Comparison |
| Capability | database client with ssh tunnel, erd from postgres database, tauri database client | Features, architecture |

## Baseline

Taken on 2026-12-23, before this work was deployed.

| Measure | Value |
|---|---|
| Indexed pages | not yet available (needs Search Console) |
| Impressions, clicks, average position per intent | not yet available (needs Search Console) |
| Web search for "Bizzi DB" | the site did not appear; only competitors did |
| Mobile Core Web Vitals | not yet available (needs real visits) |
| Visitors | not yet available (needs Web Analytics) |
| Installer downloads, all releases | 184 |
| GitHub stars | 1 |

On Windows and Linux, updates installed inside the app download the same files, so these totals overstate new users. Only the macOS `.dmg` count is free of them. Count with:

```sh
gh api repos/MiguelBizzi/bizzi-db/releases --paginate \
  -q '.[] | [.tag_name, ([.assets[] | select(.name | test("\\.(dmg|exe|deb|AppImage)$")) | .download_count] | add)] | @tsv'
```

## Monthly review, 30 minutes

1. Search Console, queries with impressions and few clicks: improve the title or description.
2. Queries at positions 8 to 20: improve the section that answers them.
3. Queries that nothing on the page answers: candidates for a page of their own.
4. The indexing and Core Web Vitals reports: fix what they list.
5. Vercel Web Analytics: referrers, countries, and visits per language page.
6. Downloads per release, with the command above.

Save the numbers in the baseline table with their date, because Vercel's free plan keeps one month. Write down every change with its date and judge it after four weeks, one change at a time where possible.

## Every quarter

Recheck each cell of the comparison table on the projects' own websites, correct it, and update `COMPARISON_CHECKED` in `apps/web/src/lib/content.ts`.

## Changing the domain

1. Change `SITE_ORIGIN` in `apps/web/src/lib/origin.ts`, and the website link in the README and on GitHub.
2. Redirect the old host permanently to the new one, path by path.
3. Use the change of address tool in Search Console.
4. Submit the new sitemap.

Do this before earning links, not after.

## Earning links

AlternativeTo, awesome-tauri, awesome-postgres, awesome-mysql, awesome-mongodb, Product Hunt, Show HN, and a technical article about the Rust and Tauri design. Read each list's rules, submit once, say that you are the author, and never buy or trade links.

## Next

- Pages per engine and "alternative to" pages, only for queries that already get impressions and only with content of their own.
- A real screenshot of the app.
