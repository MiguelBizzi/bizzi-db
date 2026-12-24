# Landing page SEO

Make the Bizzi DB landing page discoverable, accurate and measurable without changing how it feels. Implementation plan: `docs/superpowers/plans/2026-12-22-landing-page-seo.md`.

## Brief

- **Right searches:** broad, technical and long-tail queries developers make for a database client, matched by intent, not by keyword.
- **Content:** what it does, who it is for, how it differs, whether it is right for the visitor. Original, accurate, complete.
- **Technical:** fast, mobile-friendly, crawlable, correct metadata, semantic structure and structured data, secure, accessible.
- **Authority:** trust signals on the page, and earned links from reputable places.
- **Measurable:** rankings, organic traffic and behavior after landing, reviewed on a schedule.
- **Preserved:** minimalist, premium design; clear value proposition; no regressions.
- **Never:** keyword stuffing, thin pages, invented reviews or ratings, any manipulative tactic.

## What is there today (`origin/main` at v0.1.32, live site checked 2026-12-22)

| Finding | Consequence |
|---|---|
| `https://bizzidb.vercel.app/` serves an empty `<div id="root">`. All ~1,500 words need JavaScript. | Google must queue a render to see anything. Crawlers and link previews that do not run JavaScript see only the `<head>`. |
| Sitemap `<loc>` and every `hreflang` are root-relative (`SITE_ORIGIN` is not set in the deployment). | Invalid. Google requires absolute URLs, so `/pt-BR/` and `/es/` are not linked as translations. |
| No canonical. `/`, `/index.html`, `/pt-BR` and `/pt-BR/` all answer 200. | Duplicate URLs split signals. |
| `robots.txt` does not name the sitemap. | Slower discovery. |
| The title lists engines but never says "database client". The page never says "open source" or "MIT". | Misses the core query, and hides the strongest differentiator. |
| FAQ answers exist in the DOM only after a click. | Five of six answers are never indexable. |
| FAQ says update checks happen only "when you ask". The app checks on launch and every six hours (`UPDATE_CHECK_INTERVAL_MS`). | A false privacy claim, in three languages. |
| No `og:image`; the Twitter card is `summary`. | Shared links have no picture. |
| Google Fonts stylesheet blocks render from a third party. Hashed assets are served `max-age=0`. | Slower first paint and repeat visits. |
| English header overflows sideways at 1024 px (`scrollWidth` 1050). | Horizontal scroll on small laptops and tablets. |
| No analytics and no Search Console verification in the repository. | Nothing can be measured. |
| GitHub description is "db-manager", there are no topics, and the README does not link to the site. | The most authoritative page we own does not help. |
| A web search for "Bizzi DB" returns only competitors. | The brand has no presence yet. |

## Facts the design rests on

| Fact | Source |
|---|---|
| A software rich result needs a real `aggregateRating` or `review`. We have neither, so the markup helps understanding and will not show stars. | [Software app](https://developers.google.com/search/docs/appearance/structured-data/software-app) |
| FAQ rich results stopped on 2026-05-07 and the documentation was removed. | [Search updates](https://developers.google.com/search/updates) |
| Sitemap URLs must be absolute. `priority` and `changefreq` are ignored. `lastmod` counts only when it is accurate. | [Sitemaps](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap) |
| Site names come from `WebSite` markup on the home page. Subdomain sites qualify. Shared hosts such as `vercel.app` are not addressed. | [Site names](https://developers.google.com/search/docs/appearance/site-names) |
| Vercel Web Analytics includes 50,000 events a month on Hobby, with a one-month window. Custom events need Pro. | [Limits](https://vercel.com/docs/analytics/limits-and-pricing) |

## Decisions

1. **Prerender, then hydrate.** A Bun script renders each locale into its HTML file after `vite build`. No framework change.
2. **One committed origin.** `SITE_ORIGIN` becomes a constant, not a build variable that can be forgotten. A custom domain is then a one-line change.
3. **The build enforces SEO.** It fails when a page has no content, canonical, valid JSON-LD or complete alternates.
4. **No FAQPage markup and no rating.** The first is retired; the second would be invented.
5. **An honest comparison, not a sales table.** One section says who Bizzi DB suits, who should look elsewhere, and how it compares with four known clients, using facts from their own sites with the date checked.
6. **The hero headline stays.** It already says "Database Client" and carries the brand.
7. **Self-hosted fonts**, same families.
8. **Search Console and Vercel Web Analytics** for measurement. The footer discloses it, because the page also says the app has no telemetry. Downloads are read from the GitHub API, since Hobby has no custom events.
9. **The language redirect stays**, but runs before first paint so prerendered English does not flash.

## Out of scope

- Engine pages (`/postgresql`, `/mongodb`), alternative pages and guides. One landing page cannot rank for every engine and every "alternative to" query, so these are the next plan, chosen from Search Console data.
- Buying a domain, posting to directories, and a real app screenshot. `docs/seo.md` lists them.

## Limits

Nobody can promise a ranking. This work makes the site eligible and competitive; position also depends on links, age and competitors. The brand query is the first thing to expect. Broad terms such as "postgres client" are held by long-established sites.
