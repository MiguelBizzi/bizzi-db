# Adding a language

English, Brazilian Portuguese (`pt-BR`) and Latin American Spanish (`es`) ship today. The mechanism lives in `packages/i18n` (`@db/i18n`); each app owns its own catalogs. `docs/localization.md` is the style guide and glossary every translation follows. This file is the checklist for a new locale. The type checker and `catalogIssues` list whatever is left, so work until both are quiet.

## 1. The package (`packages/i18n/src`)

1. `locales.ts`: add the code to `SUPPORTED_LOCALES`, its endonym to `LOCALE_LABELS` (never translated), and its `Intl` tag to `INTL_LOCALE`.
2. `detect.ts`: add the primary subtag to `BY_PRIMARY_SUBTAG` so `navigator.languages` maps to it.
3. `catalogs/<code>.ts`: copy `catalogs/pt-BR.ts`, translate it, and register it in `catalogs/index.ts`. Type it `satisfies Translation<typeof commonEn>`. Shared concepts live under `common.terms`.
4. `glossary.ts`: add the locale's column to `GLOSSARY` and its forbidden forms to `FORBIDDEN_TERMS` (words that are wrong for the target region). Add the matching column to the glossary table and a review-rules section in `docs/localization.md`.

## 2. Both apps

Copy `src/locales/en/` to `src/locales/<code>/` in `apps/desktop` and in `apps/web`, translate every leaf, and export the folder's catalog from its `index.ts` (`ptBRApp` / `esApp` on the desktop, `ptBRWeb` / `esWeb` on the web). Import it in each app's `src/locales/index.ts` and add it to the `desktopCatalogs` / `webCatalogs` record. The web folder also holds a `meta` catalog (page title and description) that `vite/localizedPages.ts` imports. Type each file `satisfies Translation<typeof en>` so a missing or extra key fails the build.

- Plurals: a message that shows a count is an object with `one` and `other`, plus `zero` where "0" reads badly.
- Keep every `{placeholder}` and rich tag with the English names.
- Never translate product and engine names, SQL, shell syntax, `NULL`, shortcut glyphs or data. See "Never translate" in `docs/localization.md`.
- English text is never edited.

## 3. Messages Rust writes

App-authored Rust strings (validation, "Connection not found", keychain availability) stay in English in Rust. The desktop maps each exact string to a catalog key in `RUST_MESSAGES` (`apps/desktop/src/lib/rustMessages.ts`), with `{}` or `{name}` placeholders as the Rust source writes them. Add a translation for every `errors.rust.*` key. Driver and server messages are not mapped and pass through untouched.

## 4. The landing page

- `apps/web/src/lib/localeRoute.ts`: add the locale's path to `LocalePath` and `pathForLocale`. `/` stays English; each other locale is `/<code>/`.
- `apps/web/vite/localizedPages.ts`: add the path to `PATHS` and import the locale's `meta` catalog. The build emits one HTML file per locale with a localized `<title>`, description, Open Graph and JSON-LD text, `lang`, and `hreflang` alternates.
- Set `SITE_ORIGIN` (for example `https://example.com`) when building so the `hreflang` URLs are absolute. Without it they are root-relative.
- `apps/web/public/sitemap.xml` is a static file. Add a `<url>` for `/<code>/`, and add the matching `<xhtml:link rel="alternate" hreflang="<code>" href="/<code>/" />` to every `<url>` block so each one lists the full set.

## 5. macOS menu

macOS chooses the language of its own menu items (Services, Hide, Quit, Edit) from the bundle's declared localizations, not from the app's setting. `CFBundleLocalizations` is not declared yet. Declare it in the bundle's `Info.plist` and list every locale, including the new one, so macOS localizes those items. A locale missing from that list keeps the system items in English.

## 6. Verify

1. `bun run test`. The package, desktop and web catalog tests report missing or extra keys, placeholder mismatches, bad plural forms, leaves left in English, forbidden words and glossary misses. Leaves that are identical to English on purpose go in `allowIdentical`.
2. `apps/desktop/src/lib/hardcodedCopy.test.ts` and `apps/web/src/lib/hardcodedCopy.test.ts` keep hard-coded copy out of the source trees; neither needs a change for a new language.
3. Run the app and the site in the new locale. Longer languages overflow fixed-width controls first: tabs, toolbar buttons, `Select` widths, context menus, the landing page nav. Fix each by shortening the copy or letting the control grow, and re-check the other locales.
4. Have a native speaker review the pass. Add the recurring findings to `docs/localization.md`.
