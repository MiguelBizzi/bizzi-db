# Bizzi DB — guide for coding agents

Bizzi DB is a local desktop client for PostgreSQL, MySQL, SQL Server, MongoDB, and Supabase. There is no application server and no account. The React UI talks to Rust over Tauri IPC. Connections, query history, and saved SQL live in a local SQLite file. Passwords live in the OS keychain or a user-only secrets file, never in SQLite.

Read this file before changing code. The same constraints are enforced by `.claude/rules/` (Claude) and `.cursor/rules/` (Cursor; those files are symlinks of the Claude rules).

## Tech stack

- Desktop UI: React 19, TypeScript, Vite, Tailwind 4, CodeMirror 6, Motion. Package `apps/desktop` (`desktop`).
- Shell: Tauri 2.2 (`apps/desktop/src-tauri`, crate `db-desktop`). Bundle id `com.bizzidb.app` is locked; it is the app-data path, keychain service, and updater identity.
- Engines: `db-core`, `db-postgres` (tokio-postgres), `db-mysql` (mysql_async), `db-mssql` (tiberius), `db-mongo` (mongodb driver), `db-supabase` (wraps `db-postgres`).
- Local persistence: `db-storage` (rusqlite + keyring).
- File import: `db-import` (CSV, JSON and NDJSON parsing; no Tauri, no database).
- Shared TS packages: `@db/shared` (DTOs), `@db/database` (dialect modules), `@db/core` (IPC wrappers), `@db/storage` (saved-query IPC), `@db/i18n` (localization: English, Brazilian Portuguese, Spanish).
- Marketing site: `apps/web`. It is not the product.
- Tooling: Bun 1.3 workspaces, Turborepo, Rust 1.88, Cargo workspace. Versions in the root `package.json`, `[workspace.package]` in `Cargo.toml`, and `apps/desktop/src-tauri/tauri.conf.json` move together (currently 0.1.31).
- Tests: `bun test` for TypeScript, `cargo test` for Rust. No Cypress, Playwright, or Tauri window drivers.

## Directory map

```
apps/desktop/src/App.tsx          composition root: session state and command handlers
apps/desktop/src/components/      UI. TableView, SqlEditor, SchemaView, RoutineView, PendingChanges, Modals
apps/desktop/src/lib/             testable logic extracted from components
apps/desktop/src/lib/commands/    menu registry, menu model, keyboard, command bus
apps/desktop/src/lib/ddl/         SQL the app builds, split by engine (postgres/, mysql/, sqlserver/)
apps/desktop/src/lib/appearance/  themes, light and dark mode, fonts, text sizes
apps/desktop/src/lib/settings/    settings sections and page behavior
apps/desktop/src/components/Settings/  settings page, theme list, theme editor
apps/desktop/src/lib/import/      file import: column mapping, type conversion, the check pass, what gets staged
apps/desktop/src/lib/document/    MongoDB: typed document tree, edit text, shell-syntax helpers
apps/desktop/src/components/DocumentView/  MongoDB document list, editor, indexes, query tab
apps/desktop/src/components/PlatformView/  Project Overview tab (platforms such as Supabase)
apps/desktop/src-tauri/src/lib.rs Tauri commands, adapter selection, session map
apps/desktop/src-tauri/src/import.rs  file picker, dropped files, `import_*` commands and their open files
apps/desktop/src-tauri/permissions/app.toml   IPC allowlist
packages/shared/src/index.ts      TypeScript DTOs (camelCase, mirrors Rust serde)
packages/database/src/            quoting, column types, object capabilities, EngineCapabilities
packages/core/src/                one function per Tauri command (invoke wrappers)
packages/storage/src/             saved-query invoke wrappers
packages/i18n/src/                locales, detection, translator, formatters, React provider, shared `common` catalog, glossary, catalog checks
apps/desktop/src/locales/         desktop catalogs, one folder per locale (`en`, `pt-BR`, `es`)
apps/web/src/locales/             landing page catalogs, same layout
crates/core/src/                  Adapter, Session, SqlDialect, profiles, QueryError, shared SQL
crates/postgres/src/              Postgres session, catalog, filters, values, errors
crates/mysql/src/                 MySQL session, catalog, filters, values, DELIMITER splitter
crates/mssql/src/                 SQL Server session, catalog, filters, values
crates/mongo/src/                 MongoDB session, introspection, edits, indexes, export, shell parser
crates/supabase/src/              wraps Postgres: endpoint rules, managed schemas, RLS and policies, overview
crates/storage/src/               workspace.sqlite and secrets
crates/import/src/                bytes to rows: encodings, CSV, JSON, limits
docker/                           Postgres 16, MySQL 8.4, SQL Server 2022, MongoDB 8.0, and Supabase-shaped Postgres 17 seeds
apps/web/                         landing page
docs/adding-a-database.md         checklist for a new engine
docs/adding-a-language.md         checklist for a new locale
docs/localization.md              translation style guide and glossary
```

## How a call moves

1. A component or `App.tsx` calls a function in `@db/core` or `@db/storage`.
2. That function `invoke`s a Tauri command. The command name must also appear in `permissions/app.toml` or the webview gets "not allowed".
3. `apps/desktop/src-tauri/src/lib.rs` loads the profile, opens an SSH tunnel when configured (an unknown host key comes back as a question for `lib/sshHostKey.ts`), and stores `Arc<dyn Session>` in `AppState.sessions`.
4. `adapter_for` returns `PostgresAdapter`, `MysqlAdapter`, `MssqlAdapter`, or `SupabaseAdapter`. Anything else is refused. `sql_dialect_for` returns `PostgresSql` (PostgreSQL and Supabase), `MySqlSql`, or `TSqlSql` for splitting and paging.
   MongoDB is a document engine, not a relational one: `EngineKind::Document` holds a `DocumentAdapter`, `LiveSession::Document` holds `Arc<dyn DocumentSession>`, and its commands (`document_*`) call `document_session_for`. Relational commands refuse a document session. Documents cross IPC as a typed ordered tree (numbers as strings); edits travel as text that Rust parses. The query editor parses shell syntax in Rust and never evaluates JavaScript.
5. The session runs catalog SQL or the user's SQL. Constructed SQL (filters, preview, DDL) quotes identifiers and escapes literals in that engine's crate or in `lib/ddl`. SQL the user typed is sent as written.

File import does not add a path to the database. `import_pick_file` or a drop on the window gives the webview an id; `import_parse` reads the file into `ImportStore`, `import_rows` pages through it and `import_release` forgets it. `lib/import` converts the rows (`documents_check` parses the ones built for MongoDB) and stages one `import` change, applied like any other.

`query_execute` is intentionally unrestricted. Do not allowlist, rewrite, or block statements there.

On a Production connection, the SQL editor and the MongoDB query tab call `statement_risks` before a run and ask the user to confirm when it lists destructive statements. The command only reads the text (`crates/core/src/risk.rs` for SQL, `DocumentAdapter::risks` for documents). It only warns and never refuses a run: a check that fails or times out lets the run go ahead. The decision is in `lib/destructiveWarning.ts`, the dialog in `components/Modals/DestructiveWarningModal.tsx`, and the `warnDestructive` setting turns it off. Pending changes, file imports included, are not scanned: the Pending Changes drawer asks for its own second click.

## State

There is no Redux, Zustand, or context store. Open-session UI state is `useState` in `App.tsx`: profiles, folders, introspected schemas, tabs, pane layout, pending row edits, staged schema changes, SQL-tab results, activity log.

Persisted workspace (tabs, active tab per connection) goes through `workspaceLoad` / `workspaceSave` into SQLite. Sidebar width and collapsed state use `localStorage` (`lib/sidebarLayout.ts`). Motion preference does too, and so does the language: `bizzi.locale` holds `en`, `pt-BR` or `es` (`lib/localePreference.ts`), the same key the landing page uses. With nothing stored the app follows the system language (`pt*` is `pt-BR`, `es*` is `es`, anything else is English).

Appearance lives outside `App.tsx`, in `lib/appearance/appearance.ts`, and components read it with `useSyncExternalStore`. It is saved in `localStorage` as `bizzi.appearance`; `bizzi.appearance.boot` is the resolved copy that `public/theme-boot.js` applies before the first paint. Rules for colors, sizes and fonts are in `.claude/rules/theming.md`.

Pending row edits and imports (`pendingByTable`, whose `imports` hold each staged file's statements or documents) and staged schema changes (`schemaQueue`) stay in memory until the user applies them from the Pending Changes drawer. Creating a new object runs immediately. Altering or dropping an existing object is staged and reviewed with the row changes. On a SQL connection Apply builds one script and sends it through `query_execute`; on a document connection it sends each collection's row changes through `documents_apply` and each staged index drop or validator change through `collection_index_drop` or `collection_set_validator`.

The menu does not read React state directly. `useAppMenu` derives a `CommandContext`. Grids and SQL editors `registerScope` on the command bus so the focused pane receives Run, Find, and Delete. A scope registers once per id and reads changing state through refs. Overlays must set the modal gate (`modals` in `App.tsx`, or `useMenuModalGate`) or menu shortcuts fire on the window behind the dialog.

## Localization

Desktop and landing page copy lives in catalogs: `apps/desktop/src/locales/<locale>/<namespace>.ts` and `apps/web/src/locales/<locale>/`, typed against the English catalog and merged with the shared `common` namespace from `@db/i18n/catalogs`. Components read them through `useI18n()` (`t`, `format`, `systemFormat`); non-React code takes a translator. Switching language relabels the native menu, command palette and editor at runtime.

- Every string lands in `en`, `pt-BR` and `es` in the same change. English text is never edited when moved.
- `apps/desktop/src/lib/hardcodedCopy.test.ts` scans every `.ts` and `.tsx` file outside `locales/` for literal UI copy; `apps/web/src/lib/hardcodedCopy.test.ts` does the same for the landing page, over its `MIGRATED` paths and every `.tsx` file. Move the string into a catalog instead of exempting it.
- Messages Rust writes stay English there; `RUST_MESSAGES` in `lib/rustMessages.ts` maps each exact string to a catalog key. Server and driver messages pass through.
- Data (cells, SQL, exports, copied text) never takes the UI locale.
- The landing page serves `/`, `/pt-BR/` and `/es/` as real HTML files (`apps/web/vite/localizedPages.ts`). `SITE_ORIGIN` in `apps/web/src/lib/origin.ts` is the production origin of every canonical, `hreflang` and sitemap URL. `apps/web/scripts/prerender.ts` then renders the page into each file, writes `robots.txt` and `sitemap.xml`, and fails the build on the problems `scripts/pageIssues.ts` lists.
- Style guide and glossary: `docs/localization.md`. New language: `docs/adding-a-language.md`.

## API and dialect boundary

Rust types in `crates/core/src/types.rs` and TypeScript types in `packages/shared/src/index.ts` are maintained by hand and serialized as camelCase. A field added on one side and not the other breaks IPC. The routine identity field is named `oid` on every engine so saved workspace tabs keep loading; MySQL stores its own identity there.

`@db/database` decides what the UI may offer. `EngineCapabilities` flags hide controls (materialized views, `ILIKE`, `CONCURRENTLY`, partial indexes, empty database name, and so on). Do not emit another engine's syntax under a renamed flag.

What a platform knows beyond the catalog arrives as generic fields (`managed`, `rowsReadOnly`, `rowSecurity`, `policies`) and one optional `platform_overview` call. Shared UI reads those and the capability flags, never the engine name. An absent `rowSecurity` means unknown, not off.

Quoting for SQL the app builds:

- PostgreSQL identifiers use `"`, with `"` doubled. Literals use `'`, with `'` doubled.
- MySQL identifiers use backticks. String literals also escape `\`, because MySQL treats it as an escape unless `NO_BACKSLASH_ESCAPES` is on.
- Prefer bind parameters in new engine code. Postgres table filters are the exception already shipped: they send untyped literals so the column type coerces the value (`crates/postgres/src/filter.rs`). Do not "simplify" that into a cast.

`lib/ddl/registry.ts` picks `TableDdl` and `ObjectDdl` by the dialect's `family`, so Supabase uses the PostgreSQL builders. Index, view, routine, and table SQL live in `lib/ddl/<engine>/`. Row insert SQL goes through `lib/insertRow.ts` and `lib/ddl/<engine>/rowDml.ts`.

Schema refresh uses a cheap catalog fingerprint (`schema_fingerprint`). A match skips full introspection. Connect, manual refresh, and known DDL pass force.

Statement splitting for the editor is `SqlDialect` (`crates/core/src/sql.rs` for PostgreSQL, `crates/mysql/src/sql.rs` for MySQL, including `DELIMITER`). Ranges are UTF-16 code units so they line up with the editor. Read-only `SELECT` / `WITH` / `VALUES` / `TABLE` can be wrapped for paging. A statement that writes, locks, or creates something is never wrapped, because the wrapper would re-run its side effects.

Autocomplete: `lib/sqlContext.ts` decides what token is legal at the caret. `lib/sqlComplete.ts` looks up schema objects and ranks them. CodeMirror's own fuzzy matcher is disabled for that source because it rejects quoted identifiers.

## Engines today

PostgreSQL, MySQL, SQL Server, and Supabase are the registered relational adapters; MongoDB is the registered document adapter. `docs/adding-a-database.md` starts with choosing a paradigm, then is the checklist: one crate, one `DialectModule` with `lib/ddl/<engine>/`, one registry entry on each side, one seed, and one live test file; a platform on an existing engine follows its last section. The SQL Server parity matrix is `docs/superpowers/specs/2026-11-02-sql-server-design.md`; MongoDB's is `docs/superpowers/specs/2026-11-17-mongodb-multi-paradigm-design.md`; Supabase's design and verification results are `docs/superpowers/specs/2026-12-21-supabase-integration-design.md` and `2026-12-21-supabase-verification.md`.

MySQL treats the database field as an optional default schema and lists every user database. Other engines require a database name. Postgres DDL is transactional. MySQL DDL commits implicitly. SQL Server DDL is transactional when the script sets `XACT_ABORT` and splits batches on `GO`.

## Commands, menus, shortcuts

A feature the user can start needs all of the following. `handlerWiring.test.ts`, `registry.test.ts`, `menuModel.test.ts`, and `ipcPermissions.test.ts` fail when one is missing.

1. A command in `lib/commands/registry.ts` (`area.verb`, label ending in `…` when it opens a form, an accelerator, `enabled(ctx)`).
2. An accelerator that is unique, not in `lib/commands/reserved.ts`, and not `CmdOrCtrl+Alt+I` (webview devtools).
3. A menu node in `lib/commands/menuModel.ts`. Creation goes under File.
4. A handler in `App.tsx` (`useAppMenu`) or `registerScope` in the component that owns the gesture.
5. Expected-list updates in the command tests.
6. `hint: shortcutLabel(id)` on context menus and `shortcut: shortcutLabel(id)` on command-palette actions.
7. A new Tauri command listed in `permissions/app.toml`.

`lib/editorKeymap.ts` drops CodeMirror bindings that collide with menu accelerators. Editor-owned run keys are `Mod-Enter` and `Mod-Shift-Enter`; the editor handles them itself so the menu does not also fire.

Platform menu differences live in `lib/commands/platformAdapter.ts` and `menuHost.ts`. macOS attaches a native menu. Windows and Linux do not: an undecorated window cannot show a Win32 menu bar, and a hidden HMENU still captures Alt, so those platforms use a popup. Linux Quit is `app.quit` because the GTK predefined Quit cannot carry an accelerator.

## Security constraints

- Passwords and SSH secrets go through `DualSecretStore` only. Never add a password column, log a password, or `Debug`-print `ConnectConfig` without redaction (`Debug` already prints `***`).
- Validate connection fields in Rust (`validate_save_input`, pool size 1–32). The form is not the trust boundary.
- No `dangerouslySetInnerHTML`, `eval`, or `innerHTML`. CSP `img-src` is `'self' data: blob:` only.
- Do not add Tauri shell, fs, or http plugins. The updater and `allow-restart` are the existing exception.
- Unix app-data dir is `0700`, `workspace.sqlite` is `0600`.
- Do not log SQL that may contain secrets.
- `SslMode::Require` is TLS that accepts invalid certificates. `SslMode::Enabled` verifies. `Disabled` is plain TCP. This is deliberate and shared by every engine. Do not "fix" Require into verification.
- Query history stores full statement text locally. That is the product.

`SECURITY.md` is the threat model. Where it disagrees with `SslMode`, the code wins.

## Tests and local databases

```sh
bun install
bun run db:up     # Postgres 127.0.0.1:5433 postgres/postgres
                  # MySQL 8.4 127.0.0.1:3307 root/mysql, database shop
# SQL Server 2022 127.0.0.1:1434 sa/Mssql_dev_1, database shop
                  # MongoDB 8.0 127.0.0.1:27018 root/mongo (auth source admin), databases shop, analytics
                  # Supabase-shaped Postgres 17 127.0.0.1:5434 postgres/postgres (no Supabase services)
bun run dev       # desktop
bun run dev:web   # landing page
bun run test      # TS tests + cargo test --workspace --exclude db-desktop
bun run test:app  # frontend build, then the Tauri crate tests; run after touching src-tauri
bun run test:all  # db:up, then the same tests plus #[ignore] live tests
```

- New behavior starts with a failing test. A bug fix starts with a test that reproduces it.
- Put `foo.test.ts` next to `foo.ts`. Rust unit tests sit in the module; live session tests sit in `crates/*/tests/` and are `#[ignore]`.
- Extract logic out of React and test the function. Do not mount the tree unless the bug is interaction-only.
- Skip tests for type-only modules, one-line `invoke` wrappers, icons, and generated code (`apps/web/src/lib/changelog.data.ts`, `apps/desktop/src/lib/changelog.data.ts`).
- `bun run test` is enough for UI and unit changes. Run `bun run test:all` when you touch a session, preview, introspection, or a docker seed.
- CI path filters live in `.github/scripts/changed-areas.sh`. Docs-only changes skip the build.

Every commit needs a `Signed-off-by` line (Developer Certificate of Origin). `bun install` points Git at `.githooks/prepare-commit-msg`, which adds it. User-visible changes get a line under `## [Unreleased]` in `CHANGELOG.md`, written for people who use the app. Keep it short and high level: one line per feature, limits in `.claude/rules/changelog.md`.

## Comments

Comment the constraint a reader cannot see in the next line: an engine rule, a Tauri or WebKit quirk, a sentinel (`undefined` means create mode), a race, an empty `catch` that is intentional. Delete comments that restate the code, label a JSX region, or describe behavior the code no longer has.

## Quirks that cause bad patches

- Two copies of a CodeMirror or Lezer package break the editor by object identity, or strip syntax colors. Versions are pinned in the root `package.json` `overrides`. `lib/codemirrorInstances.test.ts` guards this.
- `getCurrentWindow()` throws outside Tauri (browser preview). `lib/windowChrome.ts` accounts for that.
- macOS traffic lights are drawn by `WindowControls`. `macos.rs` only hides the AppKit buttons. Closing the window does not quit.
- WebKitGTK's user agent is not a reliable Linux signal. Rust injects the platform. The proprietary NVIDIA driver needs a WebKitGTK workaround in `platform.rs`.
- An `APPIMAGE` variable inherited from another app must not steer the updater (`update_channel.rs`).
- Grid windowing mounts only rows and columns near the viewport. A CSS `transform` on a pane breaks `position: sticky` headers; pane transitions change opacity only.
- Large ERDs mount only the visible cards.
- The landing page's testimonials section is intentionally unwired. The comments in `apps/web/src/App.tsx`, `Header.tsx`, and `Testimonials.tsx` say so. Leave them.
- `apps/web/src/lib/changelog.data.ts` and its copy `apps/desktop/src/lib/changelog.data.ts` (the What's New drawer) are generated. Edit `CHANGELOG.md`, then `bun run changelog:generate`.

## Where to change what

| Task | Start here |
|---|---|
| New menu action | `lib/commands/registry.ts`, `menuModel.ts`, handler, `app.toml` if it needs IPC |
| Grid editing, filters, paging | `components/TableView/` for UI, `lib/tableFilters.ts`, `lib/filterExpression.ts`, `crates/*/src/filter.rs` |
| SQL the app generates | `lib/ddl/<engine>/` and `packages/database` quoting |
| User-typed SQL, run target, errors | `lib/runTarget.ts`, `lib/sqlQuery.ts`, `crates/core/src/sql.rs`, `crates/*/src/error.rs` |
| Autocomplete | `lib/sqlContext.ts`, `lib/sqlComplete.ts` |
| File import | `lib/import/`, `lib/pendingImport.ts`, `crates/import`, `src-tauri/src/import.rs` |
| Warning before destructive commands | `crates/core/src/risk.rs`, `crates/mongo` (`risks`), `lib/destructiveWarning.ts`, `components/Modals/DestructiveWarningModal.tsx` |
| Connection form, URI, SSL, SSH | `lib/connectionForm.ts`, `lib/connectionString.ts`, `lib/sshHostKey.ts`, `src-tauri/src/ssh_tunnel.rs` |
| Introspection | `crates/<engine>/src/objects.rs`, `schema_fingerprint` on the session |
| Saved queries | `packages/storage`, `saved_queries_*` commands |
| A new engine or platform | `docs/adding-a-database.md` |
| A new language | `docs/adding-a-language.md` |
| Any user-visible string | `.claude/rules/i18n.md`, `docs/localization.md` |
| Release | `.cursor/rules/cut-release.mdc` and `RELEASING.md` |
