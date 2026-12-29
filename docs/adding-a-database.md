# Adding a database engine

PostgreSQL, MySQL, and SQL Server are the pattern for a relational engine; MongoDB is the pattern for a document engine; Supabase is the pattern for a hosted platform on an engine the app already speaks, which has [its own section](#adding-a-platform-on-an-existing-engine) at the end. Start with the next section. A relational engine is one crate, one dialect module with its `lib/ddl/<engine>/`, one registry entry on each side, one seed, and one live test file. It is finished when the contract tests pass and the parity spec says what you implemented and what you left out.

## Choosing a paradigm

The engine boundary has a paradigm axis. Pick the side that matches how the data is shaped; do not make a document store look like tables or the reverse.

| | Relational | Document |
|---|---|---|
| Rust traits (`db-core`) | `Adapter`, `Session`, `SqlDialect` | `DocumentAdapter`, `DocumentSession` |
| TypeScript metadata (`@db/database`) | `DialectModule` (quoting, DDL, capability flags) | `DocumentEngineMeta` (nouns, connection params, index key kinds, `DocumentCapabilities`) |
| Contract test | `conformance::assert_session` | `conformance::assert_document_session` |
| Desktop process | `EngineKind::Relational`, `LiveSession::Relational` | `EngineKind::Document`, `LiveSession::Document` |

The rest of this guide describes the relational path. A document engine follows sections 1, 3 (with `assert_document_session`) and 4, implements `DocumentAdapter` and `DocumentSession` in place of the SQL contract, and fills in a `DocumentEngineMeta`. `crates/mongo` and `packages/database/src/mongo.ts` are the reference.

A collection opens in the same `TableDataGrid` and Pending Changes drawer as a SQL table, through two seams:

- **Cell codec** (`CellCodec` in `apps/desktop/src/lib/cellCodec.ts`): how a cell is displayed, edited, parsed back, compared, sorted, searched, filtered and copied. `sqlCellCodec` is the SQL behaviour; `documentCellCodec` (`lib/document/documentCellCodec.ts`) reads `DocValue` cells, keeps a missing field distinct from null, and adds "Remove field". `lib/document/collectionTable.ts` builds the synthetic `TableSchema` and rows the grid reads.
- **Change plan and preview** (`lib/document/documentPlan.ts`): turns a collection's staged bundle into the ordered operations `documents_apply` runs, and renders each as shell text for the drawer where SQL shows SQL. `remainingAfterApply` keeps the failed change and everything after it staged.

These and the rest of `lib/document` and `components/DocumentView` are MongoDB-flavoured: the editable text is Extended JSON, completion follows the Mongo shell (`shellComplete.ts`), and the preview is shell syntax. A second document engine supplies its own codec, editable-text format, operation preview and completion rather than reusing those as they are.

A new paradigm (key-value, graph) adds a trait pair in `db-core`, a `LiveSession` and `EngineKind` variant, an `EngineMeta` subtype, a tab type, and its own view. Shared UI reads `EngineMeta.paradigm` and nouns, never an engine name. Relational-only features (views, routines, the ERD, metrics) are gated on `paradigm === 'relational'` (`isRelational` in `lib/commands/registry.ts`, `isRelational` in `Sidebar.tsx`), so a new paradigm starts without them and gates its own features on its paradigm.

## 1. Register it in two places

Rust metadata lives in `crates/core/src/engines.rs` (`EngineSpec`: label, whether a database name is required, default port, `supported`). The desktop process registers the `Adapter` and `SqlDialect` trait objects in `REGISTERED_ENGINES` in `apps/desktop/src-tauri/src/lib.rs`. `db-core` cannot hold the adapters, because the engine crates depend on it. `every_supported_engine_is_registered_once` fails when the two lists disagree.

A document engine registers as `EngineKind::Document { adapter }` in the same `REGISTERED_ENGINES` list, with a `DocumentAdapter` and no `SqlDialect`.

Unknown dialect strings are errors. There is no silent fallback to PostgreSQL.

The TypeScript side is the `DIALECTS` record in `packages/database`. `objectDdlFor`, `tableDdlFor`, and `dialectMeta` read from it. `apps/desktop/src/lib/ddl/registry.ts` registers `TableDdl` and `ObjectDdl`.

## 2. Implement the contract

- Crate `crates/<engine>` implementing `Adapter`, `Session`, and `SqlDialect`. Re-export the dialect type.
- Map driver errors onto `QueryError`. `code` is the SQLSTATE when the engine has one; `vendor_code` is the engine's number. `QueryErrorPosition.column` may be absent.
- Quote identifiers and bind values in SQL the app builds. Do not rewrite SQL the user typed.
- The warning before destructive commands on Production. A SQL engine returns its `SqlFamily` from `SqlDialect::family`; add a new variant, and teach `crates/core/src/risk.rs` to read it, when its comments, strings, quoted names or statement boundaries differ from the existing ones. A document engine implements `DocumentAdapter::risks`, adding each one with `push_risk`. It only warns and never refuses a run.
- A `DialectModule`: quoting, transaction wrapper, page clause, case-insensitive match, default port and user, URI schemes, empty editor SQL, column types, object capabilities, the literals an import writes (they must hold a backslash in every session mode), the `storage` limits that decide which imported values a column would change, and the capability flags. New flags are booleans on every engine, because `engineContract.test.ts` checks each one.
- `lib/ddl/<engine>/` for table, index, routine, view, and row SQL. `planScript` joins statements with the module's `scriptSeparator` and wraps a multi-statement plan in the module's transaction.
- Pass `dialect` into every helper that emits SQL. A default of PostgreSQL is rejected by `dialectBoundary.test.ts`.

## 3. Pass the contract tests

- `packages/database/src/engineContract.test.ts` — every supported dialect fills the shared hooks and capability flags.
- `apps/desktop/src/lib/ddl/engineContract.test.ts` — every supported dialect has table and object builders.
- `apps/desktop/src/lib/dialectBoundary.test.ts` — engine syntax and engine-name branches stay inside dialect modules.
- `crates/core` — every registered engine round-trips through `dialect_str` / `parse_dialect`.
- Unit tests for the splitter, paging, filters, values, and error mapping, with no server. A SQL engine tests in its `sql.rs` which statements `risks` reports.
- File import: teach `lib/import/convertCell.ts` the engine's column type names, add it to the fixtures in `lib/import/importSql.test.ts` (`UPDATE_IMPORT_SCRIPTS=1` rewrites `crates/core/tests/fixtures/import_scripts.json`), and run that script in an `import_script_round_trips` live test.
- Ignored live tests in `crates/<engine>/tests` calling `db_core::conformance::assert_session`, plus the cases only this engine has. `bun run test:all` runs them.

## 4. Seed, CI, and the parity note

- A service in `docker-compose.yml` and idempotent scripts in `docker/<engine>/init`, documented in `docker/README.md`.
- In the `integration` job of `.github/workflows/test.yml`: the service, its `TEST_*` variables, a step that loads the seed (a GitHub service container does not mount `docker/<engine>/init`, so the job runs the scripts itself), and `-p db-<engine>` in the `cargo test` command.
- A spec under `docs/superpowers/specs/` with a capability table and a parity matrix. A missing feature needs a one-line reason.

## Adding a platform on an existing engine

A platform is a hosted product on top of an engine Bizzi DB already speaks. It gets its own entry in the connection form, and reuses that engine's adapter, splitter, DDL builders and column types underneath. `crates/supabase` and `packages/database/src/supabase.ts` are the reference. Wrap, never fork: if the platform needs a change in the base engine's code, make it generic there.

1. **Variant and registry.** Add the `DatabaseDialect` variant in `crates/core/src/types.rs` and `packages/shared`, its `EngineSpec` in `crates/core/src/engines.rs`, and an `EngineKind::Relational` entry in `REGISTERED_ENGINES` with the new adapter and the base engine's `SqlDialect`. Add the label to the `DIALECTS` pattern in `lib/rustMessages.ts`, to `common.engines` in `packages/i18n`, and a logo to `EngineLogo`.
2. **Wrapper crate.** `crates/<platform>` has an `Adapter` that calls the base adapter and a `Session` that holds the base `Box<dyn Session>`. Forward every method, including the ones the trait gives a default: a missing forward compiles and silently drops the feature. `introspect` sets `schema.dialect` and then adds what it reads over a connection of its own, in a read-only transaction with time limits (`crates/supabase/src/reader.rs`). Do not read these facts through the base session's `execute`: it takes a connection from the pool the SQL editor uses and sends `ROLLBACK` when a statement fails, which can end a transaction the user left open. Tell the user what these connections add to the pool size (`extraConnections` in the dialect metadata). A fact that cannot be read stays absent and never fails the load, and facts that can change without the catalog changing go into `schema_fingerprint`.
3. **Endpoint rules.** `check` in `crates/supabase/src/endpoint.rs` refuses hosts, ports and users the platform cannot serve before anything is sent. Connect hints and timeouts live in the wrapper too. If the platform signs its servers with a root certificate that systems do not trust, bundle it in `crates/<platform>/certs` and pass it to the base adapter (`EXTRA_ROOTS` in `crates/supabase/src/adapter.rs`), so that SSL mode Enabled can check the server. Messages the app writes are English in Rust and mapped in `lib/rustMessages.ts`.
4. **Dialect metadata.** Build the `DialectMeta` by spreading the base one (`supabaseDialect(postgres)`), keeping its `family`, and override what differs. `hostSuffixes` makes a pasted connection string pick the platform over the plain engine with the same URI scheme. `endpointIssue` mirrors the Rust check so the form can flag the field and the paste handler can correct the string before anything is saved. The Rust check stays because a saved profile never goes through the form. Register it in `DIALECTS` after the base engine, so that a plain URI scheme still resolves to the base one. `lib/ddl/registry.ts` looks table and object builders up by `family`, so those need no new folder. SQL that only the platform has, such as banning a user or creating a bucket, goes in `lib/ddl/<platform>/platformDdl.ts` as a `PlatformDdl`, registered in `PLATFORM_DDL` and read through `platformDdlFor`. `connectionTarget` (`lib/connectionTarget.ts`) decides whether an edited connection still reaches the same database, and staged changes are kept or discarded on its answer. If a field other than host, port, database or SSH server names the project, as the user does on Supabase's shared pooler, it must know that, and so must `targetLabel` beside it.
5. **Platform facts are generic data.** Use the fields that exist: `managed` on tables and routines (structure locked, schema labeled and left out of "Your schemas"), `rowsReadOnly`, `rowSecurity` and `policies`. New Rust fields are optional and skipped when absent, so other engines' JSON does not change, and `packages/shared` mirrors them. Capability flags decide which controls show: `rowSecurity` covers row level security, policies and the publication changes, whose SQL comes from the same `accessDdlFor`, and `platformOverview` covers the overview. Shared UI reads fields and flags, never the engine name.
6. **Project overview (optional).** Implement `Session::platform_overview` and set `platformOverview`. It is asked for one `PlatformGroup` at a time: `Essentials` must answer fast, and slower reads go under `Details`, which must not hold the first back. A table or column that some projects lack fails the whole statement when it is parsed, so find out what exists first (`crates/supabase/src/overview/shape.rs`). A table that can grow without bound is counted only up to a size, and beyond it the section says so. A section that cannot be read carries its own `error` and does not hide the others. When the server gives no answer, return an error instead, so the page keeps what it last showed. Like the facts in step 2, these reads stay off the session's pool. Slow ones get a connection apart from the fast ones, because reads on one connection take turns. `Session::platform_users` is the search behind the user list; its default says the engine has none.
7. **Dashboard links (optional).** `platformProject` in the dialect metadata reads the project's ref and region from the address, and returns nothing rather than a guess; without a ref the links are hidden. Build the URLs in one module (`lib/supabaseLinks.ts`) and allow their prefix under `opener:allow-open-url` in `apps/desktop/src-tauri/capabilities/default.json`, or the app refuses to open them. Show the project of the open session (`sessions.profile` in `App.tsx`), not of the saved profile, which can already point elsewhere.

Registration also needs these:

- The crate in the Cargo workspace members, and as a dependency of `apps/desktop/src-tauri`.
- The engine name in `ENGINE` and `PLATFORM_KEY` (`lib/dialectBoundary.test.ts`) and in `NEVER_TRANSLATE` (`packages/i18n/src/glossary.ts`). `catalogs.test.ts` fails if the second is skipped, but no test notices a name missing from the first two.
- A CI clippy step for tests behind a feature, such as `cloud-tests` in `.github/workflows/test.yml`, or they are never compiled.
- A new kind of endpoint problem: `EndpointIssue` is a closed union in `packages/database/src/engines.ts`. Extend it, `ENDPOINT_ISSUE_FIELDS` in `lib/connectionForm.ts`, and the `lib.connection.*` message in all three locales.

Some of the shared UI still assumes Supabase. A second platform has to generalize these first:

- `PlatformOverview.tsx` draws only the sections it lists in `cards` (one component each beside it), `lib/platformCards.ts` reads their metrics and items by name, and `lib/platformOverview.ts` names the `supabase_realtime` publication.
- `lib/supabaseLinks.ts` and the dashboard menus in `components/PlatformView/Dashboard.tsx` know only Supabase's dashboard, and `PlatformDdl` (`lib/ddl/types.ts`) lists the changes Supabase allows.
- The read-only reasons in `rowsReadOnlyReason` (`lib/schemaScope.ts`), the connection form's host hint and the transaction pooler and pooler user messages name Supabase.
- `lib/connectionString.ts` rewrites the port only for the `transactionPooler` issue, to the engine's default port with the `sessionPooler` notice, and its `PASSWORD_PLACEHOLDERS` are the ones Supabase's dashboard puts in a copied string.
- The policy template in `lib/ddl/postgres/accessDdl.ts` writes `TO authenticated`, a Supabase role.

Sections 3 and 4 above still apply. The seed imitates the platform's schemas, roles and permissions on the base engine's image (`docker/supabase/init`), and the live tests include the base engine's `assert_session`. Tests against the real service are separate, opt-in (`cloud-tests` feature) and run only against a throwaway project.
