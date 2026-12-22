# Supabase Integration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add Supabase as a fifth first-class engine that does everything PostgreSQL does in Bizzi DB and also understands a project's Auth, Storage, Realtime and row level security.

**Architecture:** `DatabaseDialect::Supabase` is a full registry entry in Rust and TypeScript. `crates/supabase` wraps `PostgresAdapter` and its `Session`, and adds platform facts as generic DTO fields plus one optional `platform_overview` method. In TypeScript, a dialect names its SQL `family`, so Supabase reuses the PostgreSQL DDL builders and column types; shared UI reads flags and fields, never the engine name.

**Tech Stack:** Rust (tokio-postgres 0.7.18, native-tls), Tauri 2.2, React 19, TypeScript, Bun 1.3, Docker (`postgres:17-alpine`).

**Spec:** `docs/superpowers/specs/2026-12-21-supabase-integration-design.md`

## Global Constraints

- **Base:** branch `feat/supabase` in a worktree cut from `origin/main` (`ddfec13` or later). `feat/editor-find-panel` has no MongoDB crate and no i18n. All paths below are as on `origin/main`.
- PostgreSQL, MySQL, SQL Server and MongoDB behave exactly as before. Their existing tests pass unedited, except lists that enumerate every engine, flag, command or menu item.
- No engine-name comparison outside `packages/database`, `lib/ddl` and the Rust registry (`dialectBoundary.test.ts`).
- SQL the user typed is sent unchanged. SQL the app builds quotes identifiers and escapes literals.
- Passwords never reach SQLite, logs, `Debug` output, notices or error text.
- Every user-visible string exists in `en`, `pt-BR` and `es` (`apps/desktop/src/locales/*`), following `.claude/rules/i18n.md`. App-authored Rust messages are also mapped in `lib/rustMessages.ts`.
- `packages/shared/src/index.ts` mirrors `crates/core/src/types.rs` in serde camelCase. New Rust fields use `#[serde(default, skip_serializing_if = "Option::is_none")]` so other engines' JSON does not change.
- No new Tauri plugins, HTTP client or second state store.
- Commits carry `Signed-off-by` (the hook adds it) and no `Co-Authored-By`.
- `bun run test` passes at the end of every task.
- **Done means verified.** The feature is finished only when every row of Task 11 has a recorded result. A check that was not run is written down as "not run", never as passed.
- **Live Supabase tests use only the throwaway project in the user's personal account.** Never open, query or change anything in the Phew.ai organization. If the signed-in account shows only Phew.ai, stop and ask.

## Review Focus

1. **A string copied from the dashboard with its placeholder** (`[YOUR-PASSWORD]`, `[YOUR-DATABASE-PASSWORD]`): the password field stays empty instead of sending the placeholder. → Task 3
2. **A local or self-hosted Supabase** (`127.0.0.1:54322`) pasted while Supabase is selected: stays Supabase, without TLS. → Task 3
3. **A role that cannot read `auth`, or a project without `storage`**: the schema loads, and only that overview section reports the problem. → Tasks 6, 9
4. **RLS state that could not be read**: shown as unknown, never as "RLS off". → Tasks 6, 8
5. **Switching from Supabase to another connection while the sidebar shows "Your schemas"**: the other database lists all its tables. → Task 7

## File Structure

| File | Responsibility |
|---|---|
| `crates/supabase/src/adapter.rs` | `SupabaseAdapter`: endpoint checks, delegate, probe, hints |
| `crates/supabase/src/endpoint.rs` | Pure rules about Supabase hosts, ports and users |
| `crates/supabase/src/session.rs` | `SupabaseSession`: delegates, then enriches |
| `crates/supabase/src/catalog.rs` | Managed schemas, RLS and policy SQL, applying facts to a `DatabaseSchema` |
| `crates/supabase/src/overview.rs` | Overview sections |
| `packages/database/src/supabase.ts` | The Supabase `DialectMeta`, built from PostgreSQL |
| `apps/desktop/src/lib/schemaScope.ts` | Which schemas and tables the sidebar and designers offer |
| `apps/desktop/src/lib/ddl/postgres/accessDdl.ts` | RLS, policy and publication SQL |
| `apps/desktop/src/components/SchemaView/PoliciesPanel.tsx` | RLS and policies for one table |
| `apps/desktop/src/components/PlatformView/PlatformOverview.tsx` | Project Overview tab |
| `apps/desktop/src/lib/platformOverview.ts` | Overview data to view model |
| `docker/supabase/init/*.sql` | Supabase-shaped seed |

---

### Task 1: Rust engine and delegating adapter

**Files:**
- Create: `crates/supabase/Cargo.toml`, `crates/supabase/src/{lib,adapter,session}.rs`
- Modify: `Cargo.toml` (member), `crates/core/src/{types,engines}.rs`, `apps/desktop/src-tauri/Cargo.toml`, `apps/desktop/src-tauri/src/lib.rs`
- Test: in-module tests in `engines.rs`, `crates/storage/src/sqlite.rs`, `crates/supabase/src/session.rs`

**Interfaces:**
- Produces:
  - `DatabaseDialect::Supabase` (serde and stored label `"Supabase"`)
  - `pub struct SupabaseAdapter;` implementing `Adapter`
  - `pub struct SupabaseSession { inner: Box<dyn Session> }` with `pub(crate) fn new(inner: Box<dyn Session>) -> Self`, implementing `Session`

- [ ] **Step 1: Write the failing tests**

```rust
// engines.rs; also add Supabase to `every_dialect_variant_round_trips_through_its_label`
#[test]
fn supabase_spec_is_relational_and_needs_a_database() {
    let s = engine_spec(DatabaseDialect::Supabase).unwrap();
    assert!(s.supported);
    assert_eq!(s.label, "Supabase");
    assert_eq!(s.paradigm, Paradigm::Relational);
    assert_eq!(s.default_port, 5432);
    assert!(s.database_required);
    assert!(s.params.is_empty());
}
```

  - `sqlite.rs`: `supabase_profile_round_trips` saves a profile with `DatabaseDialect::Supabase` and reads the same dialect back.
  - `session.rs`: `introspect_reports_the_supabase_dialect`, using a `FakeSession` whose `introspect` returns `DatabaseDialect::PostgreSQL`, asserts `DatabaseDialect::Supabase`. Keep `FakeSession` in `#[cfg(test)] mod fake`, with `execute` answering from a `Vec<(&'static str, Result<serde_json::Value, String>)>` of SQL substring to JSON; Tasks 6 and 9 reuse it.

- [ ] **Step 2: Run to verify they fail** — `cargo test -p db-core -p db-storage` → compile error, no variant `Supabase`.
- [ ] **Step 3: Implement.** `SupabaseSession` forwards every `Session` method, `routine_source` included (its trait default returns an error, so a missed forward fails silently). Register `EngineKind::Relational { adapter: &SUPABASE_ADAPTER, sql: &POSTGRES_SQL }`.
- [ ] **Step 4: Run to verify they pass** — `cargo test --workspace` (the desktop crate too: `every_supported_engine_is_registered_once`) → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(supabase): register the engine over the PostgreSQL adapter"`

---

### Task 2: TypeScript dialect, SQL family and picker

**Files:**
- Create: `packages/database/src/supabase.ts`, `apps/desktop/src/components/icons/SupabaseLogo.tsx`
- Modify: `packages/shared/src/index.ts`, `packages/database/src/{index,engines,columnTypes}.ts`, `apps/desktop/src/lib/ddl/registry.ts`, `apps/desktop/src/components/icons/EngineLogo.tsx`
- Test: `packages/database/src/{engines,engineContract,index}.test.ts`, `apps/desktop/src/lib/ddl/registry.test.ts`, `apps/desktop/src/lib/dialectBoundary.test.ts`

**Interfaces:**
- Produces:
  - `type SqlFamily = 'PostgreSQL' | 'MySQL' | 'SQLServer'`; `DialectMeta.family: SqlFamily`
  - `EngineCapabilities` gains `rowSecurity: boolean`, `publications: boolean`, `platformOverview: boolean`: true for Supabase, false for the other three
  - `EngineMeta` gains `hostSuffixes?: string[]`, `defaultHost?: string`, `defaultPoolSize?: number`, `endpointIssue?: (e: { host: string; port: number; user: string }) => EndpointIssue | null`
  - `type EndpointIssue = 'transactionPooler' | 'poolerUser'`
  - `supabaseDialect(postgres: DialectMeta): DialectMeta` in `supabase.ts` (taking the base as an argument avoids an import cycle)

- [ ] **Step 1: Write the failing tests**

```ts
test('Supabase speaks PostgreSQL with platform features on', () => {
  const { Supabase, PostgreSQL } = DIALECTS;
  expect(Supabase.family).toBe('PostgreSQL');
  expect(Supabase.label).toBe('Supabase');
  expect(Supabase.quoteIdent).toBe(PostgreSQL.quoteIdent);
  expect(Supabase.capabilities).toEqual({
    ...PostgreSQL.capabilities, rowSecurity: true, publications: true, platformOverview: true,
  });
  expect(Supabase.defaultSsl).toBe(true);
  expect(Supabase.defaultPoolSize).toBe(4);
  expect(Supabase.defaultHost).toBe('');
  expect(Supabase.hostSuffixes).toEqual(['supabase.co', 'supabase.com']);
});
test('endpointIssue flags what the shared pooler cannot serve', () => {
  const issue = DIALECTS.Supabase.endpointIssue!;
  const pooler = 'aws-0-eu-west-1.pooler.supabase.com';
  expect(issue({ host: pooler, port: 6543, user: 'postgres.abc' })).toBe('transactionPooler');
  expect(issue({ host: pooler, port: 5432, user: 'postgres' })).toBe('poolerUser');
  expect(issue({ host: pooler, port: 5432, user: 'postgres.abc' })).toBeNull();
  expect(issue({ host: 'db.abc.supabase.co', port: 6543, user: 'postgres' })).toBeNull();
  expect(issue({ host: '127.0.0.1', port: 54322, user: 'postgres' })).toBeNull();
});
```

  - Picker order: `['PostgreSQL', 'MySQL', 'SQLServer', 'Supabase', 'MongoDB']`.
  - `columnTypesFor('Supabase')` equals `columnTypesFor('PostgreSQL')`; `objectDdlFor('Supabase')` and `tableDdlFor('Supabase')` are the PostgreSQL objects.
  - Add the three flags to `CAPABILITY_FLAGS`, and `Supabase` to both alternations of `ENGINE_COMPARE`.

- [ ] **Step 2: Run to verify they fail** — `bun test packages/database apps/desktop/src/lib` → FAIL.
- [ ] **Step 3: Implement.** `columnTypesFor` and the three registry lookups resolve `dialectMeta(dialect)?.family` first, so a later platform needs no registry line. `uriSchemes` repeats `['postgres', 'postgresql']`; PostgreSQL stays first in the record, so a plain Postgres URI still resolves to it.
- [ ] **Step 4: Run to verify they pass** — same command, then `bun run lint` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(desktop): add the Supabase dialect and SQL families"`

---

### Task 3: Connection string and form

**Files:**
- Modify: `apps/desktop/src/lib/connectionString.ts`, `connectionForm.ts`, `apps/desktop/src/components/Modals/ConnectionModal.tsx`, `locales/*/{connection,lib}.ts`
- Test: `connectionString.test.ts`, `connectionForm.test.ts`

**Interfaces:**
- Consumes: Task 2's `EngineMeta` fields.
- Produces: the successful `ParseConnectionStringResult` gains `notices?: ('sessionPooler' | 'passwordPlaceholder')[]`, absent when empty.

- [ ] **Step 1: Write the failing tests**

| Pasted | Expected |
|---|---|
| `postgresql://postgres:pw@db.abc.supabase.co:5432/postgres` | Supabase, port 5432, `require`, no notices |
| `postgresql://postgres.abc:pw@aws-0-eu-west-1.pooler.supabase.com:6543/postgres` | Supabase, port **5432**, `notices: ['sessionPooler']` |
| `postgresql://postgres:pw@db.abc.supabase.co:6543/postgres` | Supabase, port 6543, no notices |
| `postgresql://postgres:[YOUR-PASSWORD]@db.abc.supabase.co:5432/postgres` | password `''`, `notices: ['passwordPlaceholder']` |
| the same with `[YOUR-DATABASE-PASSWORD]` | the same |
| `postgresql://u:p@notsupabase.co/db`, `postgresql://u:p@supabase.co.evil.com/db` | PostgreSQL |
| `mysql://u:p@db.abc.supabase.co/x` | MySQL |

  - `applyParsedConnection`: with Supabase selected, a parsed `postgresql://postgres:postgres@127.0.0.1:54322/postgres` keeps `dialect: 'Supabase'` and gives `sslMode: 'disabled'`. With MySQL selected it becomes PostgreSQL.
  - `applyDialectDefaults` from the untouched default form to Supabase: host `''`, `sslMode: 'require'`, `poolSize: 4`, name `Local PostgreSQL` → `Supabase`. Switching back restores host `127.0.0.1`, `disabled`, pool size 8 and `Local PostgreSQL`. A host the user typed survives both switches.
  - `connectionFormErrors`: `transactionPooler` sets `port`; `poolerUser` sets `username`.

- [ ] **Step 2: Run to verify they fail** — `bun test apps/desktop/src/lib/connection` → FAIL.
- [ ] **Step 3: Implement.** After the scheme picks a base engine, an engine that shares a scheme and whose `hostSuffixes` contains the host, or a parent domain of it, wins. Engines without the new fields take today's path. English copy:
  - sessionPooler: `Port 6543 is Supabase's transaction pooler, which does not support prepared statements. Bizzi DB will use the session pooler on port 5432.`
  - passwordPlaceholder: `Replace the placeholder with your database password.`
  - `port` error: `Use port 5432. The shared pooler's transaction mode (6543) does not support prepared statements.`
  - `username` error: `The shared pooler needs the project ref in the username, such as postgres.abcdefghijkl.`
  - Host hint when the engine has `hostSuffixes`: `Copy the string from Connect in your Supabase dashboard. Use the session pooler if your network has no IPv6.`
- [ ] **Step 4: Run to verify they pass** — `bun test apps/desktop` → PASS.
- [ ] **Step 5: Check it in the browser preview** — five engines render in the picker; pasting the second table row shows the notice and port 5432.
- [ ] **Step 6: Commit** — `git commit -m "feat(desktop): recognize Supabase connection strings"`

---

### Task 4: Endpoint checks and helpful connection errors

**Files:**
- Create: `crates/supabase/src/endpoint.rs`
- Modify: `crates/supabase/src/adapter.rs`, `apps/desktop/src/lib/rustMessages.ts`, `locales/*/errors.ts`
- Test: in `endpoint.rs`; `apps/desktop/src/lib/rustMessages.test.ts`

**Interfaces:**
- Produces: `pub(crate) enum Endpoint { Direct, SharedPooler, Other }`, `pub(crate) fn classify(host: &str) -> Endpoint`, `pub(crate) fn check(host: &str, port: u16, user: &str) -> Result<(), String>`, `pub(crate) fn with_hint(host: &str, message: String) -> String`

- [ ] **Step 1: Write the failing tests**
  - `classify`: `db.abc.supabase.co` → Direct; `aws-0-eu-west-1.pooler.supabase.com`, also upper-case → SharedPooler; `127.0.0.1`, `pooler.supabase.com.evil.com` → Other.
  - `check` applies Task 2's four rules. 6543 on the shared pooler returns `Use port 5432. The shared pooler's transaction mode (6543) does not support prepared statements.`
  - `with_hint` on a direct host appends `This host may only be reachable over IPv6. If your network has no IPv6, use the session pooler string from Connect in your Supabase dashboard.` Other hosts are unchanged.
- [ ] **Step 2: Run to verify they fail** — `cargo test -p db-supabase endpoint` → FAIL.
- [ ] **Step 3: Implement.** `connect` runs `check`, delegates, then probes with `execute("SELECT 1", None)`: the pool is lazy, and `execute` reports a failed connection inside the result's `error`, not as `Err`. Both forms go through `with_hint`. `test_connection` does the same around the delegate. Through an SSH tunnel `cfg.host` is loopback, so these rules do not apply; Task 3's form errors cover that case.
- [ ] **Step 4: Run to verify they pass** — `cargo test -p db-supabase && bun test apps/desktop/src/lib/rustMessages.test.ts` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(supabase): explain pooler and IPv6 connection failures"`

---

### Task 5: Verified TLS with the Supabase root certificate

**Files:**
- Create: `crates/supabase/certs/prod-ca-2021.crt`
- Modify: `crates/postgres/src/{lib,session}.rs`, `crates/supabase/src/adapter.rs`, `SECURITY.md`
- Test: in `crates/postgres/src/session.rs`, `crates/supabase/src/adapter.rs`

**Interfaces:**
- Produces: `impl PostgresAdapter { pub async fn connect_with_roots(&self, cfg: &ConnectConfig, extra_roots_pem: &[&[u8]]) -> Result<Box<dyn Session>, AdapterError> }`. `Adapter::connect` calls it with `&[]`.

- [ ] **Step 1: Get the certificate from the user.** It comes from the dashboard (Database Settings → SSL Configuration). Ask for the file; do not fetch it from a third-party URL. Record its SHA-256 and expiry in `SECURITY.md`. **If it is not available, skip this task**: `require` is the default and works without it. List `SSL: enabled` as unsupported in the Task 11 parity matrix.
- [ ] **Step 2: Write the failing tests** — `connect_with_roots` returns an error for a root that is not PEM; `embedded_root_parses` loads the certificate with `native_tls::Certificate::from_pem`.
- [ ] **Step 3: Run to verify they fail** — `cargo test -p db-postgres -p db-supabase` → FAIL.
- [ ] **Step 4: Implement** with `TlsConnectorBuilder::add_root_certificate`, which adds to the system roots. Only `SupabaseAdapter` passes a root.
- [ ] **Step 5: Run to verify they pass** — same command → PASS.
- [ ] **Step 6: Commit** — `git commit -m "feat(supabase): verify the server with Supabase's root certificate"`

---

### Task 6: Seed, managed objects, RLS and policies

**Files:**
- Create: `crates/supabase/src/catalog.rs`, `crates/supabase/tests/session.rs`, `docker/supabase/init/{01_roles,02_platform,03_app}.sql`
- Modify: `crates/core/src/types.rs`, `packages/shared/src/index.ts`, `crates/supabase/src/session.rs`, `docker-compose.yml`, `docker/README.md`, `.github/workflows/test.yml`
- Modify where `TableSchema` or `RoutineDefinition` literals are built in the other engine crates: new fields `None`

**Interfaces:**
- Produces, mirrored in TypeScript as optional camelCase fields:

```rust
// TableSchema
pub managed: Option<bool>,         // the platform owns the structure
pub rows_read_only: Option<bool>,
pub row_security: Option<bool>,    // None: unknown, or the engine has none
pub policies: Option<Vec<PolicyDefinition>>,
// RoutineDefinition
pub managed: Option<bool>,

pub struct PolicyDefinition {
    pub name: String,
    pub command: String,           // ALL, SELECT, INSERT, UPDATE, DELETE
    pub permissive: bool,
    pub roles: Vec<String>,
    pub using_expr: Option<String>,
    pub check_expr: Option<String>,
}
```

  - `catalog.rs`: `pub(crate) const MANAGED_SCHEMAS: &[&str]`, `pub(crate) fn mark_managed(schema: &mut DatabaseSchema)`, `pub(crate) fn apply_access(schema: &mut DatabaseSchema, facts: AccessFacts)`
  - `session.rs`: `pub(crate) async fn query_json(session: &dyn Session, sql: &str) -> Result<serde_json::Value, AdapterError>`. `sql` returns one row with one `text` column of JSON. It runs as `BEGIN READ ONLY; SET LOCAL statement_timeout = '5s'; <sql>; COMMIT;` and turns a result's `error` into `Err`. Correction from the final review: these reads run on a separate connection (`reader.rs`), never on the pool the SQL editor uses, because the `COMMIT` there would end a transaction the user left open.

- [ ] **Step 1: Create the seed.** Service `supabase`, `postgres:17-alpine`, `127.0.0.1:${SUPABASE_PORT:-5434}`, `POSTGRES_USER: supabase_admin`, password `postgres`, database `postgres`.
  - Roles: `postgres` (login, password `postgres`, `CREATEROLE BYPASSRLS`, **not** superuser, as on the platform), `anon`, `authenticated`, `service_role`, and `limited` / `limited` with access to `public` only.
  - Platform, owned by `supabase_admin` with DML granted to `postgres`: `auth.{users,identities,sessions,refresh_tokens,audit_log_entries,schema_migrations}`, `storage.{buckets,objects,migrations}`, `realtime.{messages,schema_migrations}`, one function in `auth`. `storage` columns follow the [schema page](https://supabase.com/docs/guides/storage/schema/design). `auth.users` needs `id, email, email_confirmed_at, last_sign_in_at, is_anonymous, raw_app_meta_data, raw_user_meta_data, created_at`.
  - App, owned by `postgres`: `public.users` (the conformance table; emails contain `user`), `public.todos` with RLS and two policies (one with `USING` and `WITH CHECK`, one `SELECT` for `authenticated`), `public.open_notes` without RLS, view `public.todo_titles`, publication `supabase_realtime` holding `public.todos`.
  - Rows: 3 auth users (2 confirmed, 1 anonymous), 2 buckets (1 public), 3 objects.
- [ ] **Step 2: Write the failing tests**
  - Unit: `mark_managed` flags `auth.users` and an `extensions` routine, not `public.todos`. `rows_read_only` is true for exactly `storage.objects`, `auth.schema_migrations`, `storage.migrations`, `realtime.schema_migrations`.
  - Unit, with `FakeSession`: when the access query fails, `introspect` still succeeds, `managed` is set, and `row_security` and `policies` are `None` on every table.
  - Live (`#[ignore]`): `assert_session` with the `public.users` seed; `introspect_reads_rls_and_policies` (`todos` true with 2 policies and their expressions, `open_notes` false with `Some(vec![])`); `introspect_as_limited_succeeds`; `fingerprint_changes_with_rls_policy_and_publication` (three DDL statements, each changing the fingerprint, each undone); `postgres_cannot_alter_auth_users` (category `Permission`).
- [ ] **Step 3: Run to verify they fail** — `docker compose up -d --wait supabase && cargo test -p db-supabase -- --include-ignored` → FAIL.
- [ ] **Step 4: Implement.**
  - `MANAGED_SCHEMAS`: `auth, cron, etl, extensions, net, pgsodium, pgsodium_masks, pgbouncer, pgtle, pgmq, realtime, _realtime, storage, supabase_functions, supabase_migrations, vault, graphql, graphql_public`.
  - Access facts come from `pg_class.relrowsecurity` for relkinds `r` and `p`, and from `pg_policies`. Views keep `row_security: None`.
  - Fingerprint: `"{inner}:{md5}"` over `relrowsecurity`, `pg_policies` and `pg_publication_tables`. If that query fails, use the inner fingerprint alone.
- [ ] **Step 5: Run to verify they pass** — same command, then `cargo test --workspace --exclude db-desktop` → PASS.
- [ ] **Step 6: Wire CI** — add the service, `TEST_SUPABASE_{HOST,PORT,USER,PASSWORD,DB}`, a "Seed Supabase" step running the scripts as `supabase_admin`, and `cargo test -p db-supabase --locked -- --include-ignored`. Document the service in `docker/README.md`, including that it imitates the platform's shape and does not run Supabase services.
- [ ] **Step 7: Commit** — `git commit -m "feat(supabase): read managed schemas, RLS and policies"`

---

### Task 7: Sidebar scope and guards on managed objects

**Files:**
- Create: `apps/desktop/src/lib/schemaScope.ts`
- Modify: `Sidebar.tsx`, `lib/tableActions.ts`, `tableManagementMenu.tsx`, `routineMenu.tsx`, `lib/commands/{context,registry,appContext}.ts`, `App.tsx`, `CreateTableDesigner.tsx`, `ViewDesigner.tsx`, `RoutineDesigner.tsx`, `TableSchemaDesigner.tsx`, `locales/*/{shell,menu,schema,table}.ts`
- Test: `lib/schemaScope.test.ts`, `tableManagementMenu.test.ts`, `lib/commands/registry.test.ts`

**Interfaces:**
- Consumes: `managed`, `rowsReadOnly` from Task 6.
- Produces:
  - `type SchemaScope = 'ALL' | 'USER' | { schema: string }`
  - `resolveSchemaScope(selected: SchemaScope | null, objects: Scoped[]): SchemaScope`, where `type Scoped = { schema: string; managed?: boolean }`
  - `inScope(scope: SchemaScope, object: Scoped): boolean`
  - `creatableSchemas(objects: Scoped[]): string[]`
  - `CommandContext.structureLocked: boolean`, false in `EMPTY_CONTEXT`

- [ ] **Step 1: Write the failing tests**

```ts
const pg = [{ schema: 'public' }, { schema: 'sales' }];
const sb = [{ schema: 'public' }, { schema: 'auth', managed: true }];
expect(resolveSchemaScope(null, pg)).toBe('ALL');
expect(resolveSchemaScope(null, sb)).toBe('USER');
expect(resolveSchemaScope('USER', pg)).toBe('ALL'); // switched connection
expect(resolveSchemaScope('ALL', sb)).toBe('ALL');
expect(inScope('USER', sb[1])).toBe(false);
expect(inScope({ schema: 'auth' }, sb[1])).toBe(true);
expect(creatableSchemas(sb)).toEqual(['public']);
expect(creatableSchemas(pg)).toEqual(['public', 'sales']);
```

  - A managed table's menu disables `edit`, `newIndex`, `empty` and `delete`, and keeps `open`, `openSql`, `copySchema`. An unmanaged table's menu equals today's.
  - `file.newIndex` is disabled when `structureLocked` is true.

- [ ] **Step 2: Run to verify they fail** — `bun test apps/desktop` → FAIL.
- [ ] **Step 3: Implement.**
  - The schema `Select` offers "Your schemas" only when a managed object exists, then "All schemas", then the user's schemas, then managed ones suffixed "(Supabase)" from `engineMeta().label`. The object count follows the scope.
  - Managed tables show a lock icon titled `Managed by {engine}. Its structure cannot be changed here.`
  - Schema pickers in the three designers use `creatableSchemas`; a routine or view in a managed schema opens read-only.
  - In `TableSchemaDesigner`, a managed table hides add, edit and delete for columns and indexes.
  - `rowsReadOnly` passes `readOnly` and `readOnlyReason` to `TableDataGrid`. For `storage.objects`: `Deleting or editing these rows does not change the stored files. Use the Storage API or the Supabase dashboard.` For the migration tables: `Supabase does not allow changes to this table.`
  - Other managed tables, such as `auth.users` and `storage.buckets`, stay editable through Pending Changes.
- [ ] **Step 4: Run to verify they pass** — `bun test apps/desktop` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(desktop): separate platform schemas from the user's own"`

---

### Task 8: Row level security in the schema designer

**Files:**
- Create: `apps/desktop/src/lib/ddl/postgres/accessDdl.ts`, `apps/desktop/src/components/SchemaView/PoliciesPanel.tsx`
- Modify: `lib/ddl/registry.ts`, `lib/ddl/types.ts`, `lib/schemaQueue.ts`, `PendingChangesDrawer.tsx` (labels), `TableSchemaDesigner.tsx`, `CreateTableDesigner.tsx`, `Sidebar.tsx`, `App.tsx`, `locales/*/{schema,pending,shell}.ts`
- Test: `lib/schemaScope.test.ts`, `lib/ddl/postgres/accessDdl.test.ts`, `lib/ddl/registry.test.ts`, `lib/schemaQueue.test.ts`

**Interfaces:**
- Produces:

```ts
type TableRef = { schema: string; name: string };
interface AccessDdl {
  setRowSecurity(table: TableRef, enabled: boolean): string;
  dropPolicy(table: TableRef, policy: string): string;
  policyTemplate(table: TableRef): string;
  setPublished(publication: string, table: TableRef, published: boolean): string;
}
accessDdlFor(dialect: DatabaseDialect): AccessDdl | undefined; // defined when capabilities.rowSecurity
```

  - `SchemaObjectKind` gains `'rowSecurity' | 'policy' | 'publication'`
  - `rowSecurityBadge(table: TableSchema, defaultSchema: string): 'off' | null` in `lib/schemaScope.ts`
  - Staging keys: `rowSecurityKey(table)` → `rls:<id>`, `policyChangeKey(table, policy)` → `policy:<id>:<policy>`, `publicationKey(publication, table)` → `publication:<publication>:<id>`

- [ ] **Step 1: Write the failing tests**

```ts
const t = { schema: 'public', name: 'to"dos' };
expect(setRowSecurity(t, true)).toBe('ALTER TABLE "public"."to""dos" ENABLE ROW LEVEL SECURITY;');
expect(setRowSecurity(t, false)).toBe('ALTER TABLE "public"."to""dos" DISABLE ROW LEVEL SECURITY;');
expect(dropPolicy(t, 'own rows')).toBe('DROP POLICY "own rows" ON "public"."to""dos";');
expect(setPublished('supabase_realtime', t, true)).toBe('ALTER PUBLICATION "supabase_realtime" ADD TABLE "public"."to""dos";');
expect(setPublished('supabase_realtime', t, false)).toBe('ALTER PUBLICATION "supabase_realtime" DROP TABLE "public"."to""dos";');
expect(accessDdlFor('PostgreSQL')).toBeUndefined();
expect(accessDdlFor('Supabase')).toBeDefined();
```

  - `rowSecurityBadge` returns `'off'` only for an unmanaged, non-view table in the default schema with `rowSecurity === false`; `undefined` gives `null`.

- [ ] **Step 2: Run to verify they fail** — `bun test apps/desktop/src/lib` → FAIL.
- [ ] **Step 3: Implement.**
  - A "Policies" tab in `TableSchemaDesigner`, shown when `accessDdlFor(dialect)` exists: RLS state (on, off, or `Could not read row level security`), a switch that stages the change, and the policy list with command, roles, `USING` and `WITH CHECK`. The switch is disabled on managed tables.
  - Delete stages `dropPolicy`. "New policy" opens a SQL tab with `policyTemplate`: `CREATE POLICY "policy_name" ON <table> FOR SELECT TO authenticated USING (true);`
  - Staging "enable" on a table with no policies warns `The API roles cannot read or write this table until you add a policy.` Staging "disable" warns `Any role with a grant on this table can read and write it through the API.`
  - The sidebar shows an "RLS off" badge from `rowSecurityBadge`.
  - `CreateTableDesigner` shows an `Enable row level security` checkbox, checked by default, when `accessDdlFor(dialect)` exists. The statement is appended to the create script and shows in the SQL preview.
- [ ] **Step 4: Run to verify they pass** — `bun test apps/desktop` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(desktop): show and manage row level security"`

---

### Task 9: Overview data

**Files:**
- Create: `crates/supabase/src/overview.rs`, `packages/core/src/platform/index.ts`
- Modify: `crates/core/src/{adapter,types,lib}.rs`, `packages/shared/src/index.ts`, `packages/core/src/index.ts`, `crates/supabase/src/session.rs`, `apps/desktop/src-tauri/src/lib.rs`, `apps/desktop/src-tauri/permissions/app.toml`
- Test: in `overview.rs`; `crates/supabase/tests/session.rs`; `ipcPermissions.test.ts` covers the allowlist

**Interfaces:**
- Consumes: `query_json`, `FakeSession`.
- Produces:

```rust
pub struct PlatformOverview { pub sections: Vec<PlatformSection> }
pub struct PlatformSection {
    pub id: String,                              // auth, storage, realtime, security, extensions
    pub error: Option<String>,
    pub metrics: Vec<PlatformMetric>,            // { key: String, value: i64 }
    pub items: Vec<PlatformItem>,
}
pub struct PlatformItem {
    pub kind: String,                            // bucket, publishedTable, openTable, bypassView, extension
    pub schema: Option<String>,
    pub name: String,
    pub details: BTreeMap<String, String>,
}
// Session trait, default: Err("This database has no project overview")
async fn platform_overview(&self) -> Result<PlatformOverview, AdapterError>;
```

  - IPC `platform_overview(connectionId: string): Promise<PlatformOverview>`; `platformOverview(connectionId)` in `@db/core`

- [ ] **Step 1: Write the failing tests**
  - Unit: when the `auth` query fails with `permission denied for schema auth`, `auth.error` holds that text and the other four sections are filled. Section order is always `auth, storage, realtime, security, extensions`.
  - Live, on the seed: `auth` metrics `users=3, confirmed=2, anonymous=1`; `storage` metrics `buckets=2, publicBuckets=1, objects=3` with two `bucket` items; `realtime` metric `allTables=0` with one `publishedTable` `public.todos`; `security` lists `open_notes` as `openTable` and `todo_titles` as `bypassView`, never `todos`.
  - Live, as `limited`: `auth` and `storage` have errors, `security` does not.
- [ ] **Step 2: Run to verify they fail** — `cargo test -p db-supabase -- --include-ignored` → FAIL.
- [ ] **Step 3: Implement.** Each section is one `query_json` call, run in turn, so the page holds one connection.
  - `auth`: counts on `auth.users`, `sessions` from `auth.sessions`, `signedInLast7Days` from `last_sign_in_at`.
  - `storage`: buckets with `public`, `fileSizeLimit`, `allowedMimeTypes` and object count; `totalBytes` from `metadata->>'size'`.
  - `realtime`: `pg_publication` and `pg_publication_tables` for `supabase_realtime`. No publication gives `published=0` and no error.
  - `security`: `public` tables with `relrowsecurity = false`; `public` views whose `reloptions` lack `security_invoker` set to `true`, `on` or `1`.
  - `extensions`: `pg_extension` name and version.
  - Never select password hashes, tokens or `vault` values.
- [ ] **Step 4: Run to verify they pass** — same command, then `bun test apps/desktop/src/lib/ipcPermissions.test.ts` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(supabase): report Auth, Storage, Realtime and security state"`

---

### Task 10: Project Overview tab

**Files:**
- Create: `apps/desktop/src/components/PlatformView/PlatformOverview.tsx`, `apps/desktop/src/lib/platformOverview.ts`, `locales/*/platform.ts`
- Modify: `TabType` in `packages/shared/src/index.ts` and `crates/core/src/types.rs`, `lib/commands/{registry,menuModel,context,appContext}.ts`, `App.tsx`, `TabsBar.tsx` (icon), `Sidebar.tsx`, `CommandPalette.tsx`, `locales/*/{commands,palette,shell,app}.ts`, `locales/*/index.ts`
- Test: `lib/platformOverview.test.ts`, `lib/commands/{registry,menuModel}.test.ts`, serde test in `types.rs`

**Interfaces:**
- Consumes: Task 8's `accessDdlFor`, staging keys; Task 9's `platformOverview`.
- Produces: `TabType` `'platform_overview'`; command `view.platform`, accelerator `CmdOrCtrl+Alt+P`; `CommandCapabilities.platformOverview: boolean`; `publishableTables(tables: TableSchema[], overview: PlatformOverview): TableSchema[]`

- [ ] **Step 1: Write the failing tests**
  - `view.platform` is enabled only with a connection open and `capabilities.platformOverview` true. It follows `view.erd` in the View menu.
  - `conn.refreshTable` is also enabled when `activeTabType` is `'platform_overview'`, where its label is `Refresh Overview`.
  - A workspace tab with type `platform_overview` round-trips through serde.
  - `publishableTables` leaves out views, managed tables and tables already published, and returns `[]` when `allTables` is 1.
- [ ] **Step 2: Run to verify they fail** — `bun test apps/desktop && cargo test -p db-core` → FAIL.
- [ ] **Step 3: Implement.** One tab per connection, opened from the menu, the palette and a sidebar button beside the ERD (each shows `shortcutLabel('view.platform')`). It loads on open, on `conn.refreshTable` and after an applied change, and ignores a response for a connection that is no longer current.
  - **Auth:** metrics; "Open users" and "Open sessions" open those tables.
  - **Storage:** bucket list; "Open" goes to `storage.objects` filtered by `bucket_id`, through the grid's existing `filterRequest`.
  - **Realtime:** published tables with Remove, and an "Add table" select. Both stage `setPublished`. When `allTables` is 1, show `This publication includes every table` and no controls.
  - **Security:** tables without RLS with "Enable RLS" (stages Task 8's change with its warning), and views that bypass RLS with `Recreate it with security_invoker = true to apply the caller's policies.`
  - **Extensions:** names and versions.
  - A section with `error` shows it in an `ErrorNotice` inside that card.
- [ ] **Step 4: Run to verify they pass** — same command → PASS.
- [ ] **Step 5: Check it in the desktop app** on the seed: all five sections, staging and applying a publication change, both themes, and Spanish without clipped labels.
- [ ] **Step 6: Commit** — `git commit -m "feat(desktop): add the project overview tab"`

---

### Task 11: Verification

Runs on the finished branch, on the Docker seed first and then on the real project. Use superpowers:verification-before-completion.

**Files:**
- Create: `crates/supabase/tests/cloud.rs`, `docker/supabase/cloud/{seed,teardown}.sql`, `docs/superpowers/specs/2026-12-21-supabase-verification.md` (the results log)
- Modify: `crates/supabase/Cargo.toml` (feature `cloud-tests`), `crates/{postgres,mysql,mssql}/tests/session.rs`, `crates/mongo/tests/session.rs`, the spec (parity matrix)

**Interfaces:**
- `cloud.rs` is compiled only with `--features cloud-tests`, so CI's `--include-ignored` never reaches it. It reads `TEST_SUPABASE_CLOUD_{REF,POOLER_HOST,PASSWORD}` from the environment.
- `fn guard(session)` runs first in every cloud test. It fails unless the pooler user is `postgres.<REF>` and `public.bizzi_test_marker` holds one row equal to `<REF>`. A test can then never write to another project.

- [ ] **Step 1: Automated suites.** Run `bun run test:all`, `bun run lint`, `cargo fmt --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test -p db-desktop`. Log each command with its pass, fail and skip counts, next to the same counts from the base commit. No test that existed before may be missing, skipped or loosened.

- [ ] **Step 2: Regression tests for the other engines.**
  - Live, one per engine: `introspect_has_no_platform_fields` serializes the schema and asserts that `managed`, `rowsReadOnly`, `rowSecurity` and `policies` appear nowhere in the JSON.
  - `git diff origin/main -- '*.test.ts' 'crates/*/tests'` shows only additions, plus the enumerating lists that Global Constraints allows.
  - In the app, for PostgreSQL, MySQL, SQL Server and MongoDB: connect from an existing profile, browse, edit and apply a row, run a query, create and drop an index, export CSV, restart and restore tabs. The sidebar opens on all schemas, with no lock icon, RLS badge, Policies tab or overview command.
  - A workspace created by the released app opens in the new build with its connections, tabs and saved queries.

- [ ] **Step 3: Set up the real project** in the user's **personal** Supabase account, on the Free plan, named `bizzi-db-test`. Claude in Chrome may drive the dashboard.
  - Before creating anything, confirm the organization shown is not Phew.ai and that the cost shown is $0.
  - The user signs in and sets the database password. They put it in `.env.supabase.local`, which `.gitignore` already covers (`.env*`); it never goes in chat, a commit or a log.
  - `seed.sql` creates the Task 6 app objects, `public.bizzi_test_marker`, and `public.big_events` with 50,000 rows. Run it in the dashboard's SQL editor. Create 3 mock users (`@example.com`) in Authentication and 2 buckets (1 public) with 3 small files in Storage, so those rows come from the real services.

- [ ] **Step 4: Automated cloud tests.** `cargo test -p db-supabase --features cloud-tests --test cloud -- --test-threads=1`:
  - `session_pooler_passes_conformance`: `assert_session` over the pooler with `require`.
  - `transaction_pooler_is_refused`: port 6543 returns the Task 4 message without opening a connection.
  - `wrong_password_and_unknown_ref_are_reported`: both fail within 15 seconds, and the error text does not contain the password.
  - `managed_schemas_match_the_platform`: prints every schema the project has. Any platform schema missing from `MANAGED_SCHEMAS` fails the test.
  - `platform_refuses_what_the_ui_hides`: `ALTER TABLE auth.users`, `CREATE INDEX` on `storage.objects` and `INSERT` into `storage.migrations` each fail. If one succeeds, fix Task 7's rule.
  - `rls_really_applies`: in a transaction with `SET LOCAL ROLE anon`, a table created with the designer's default script returns no rows, and returns them after a `SELECT` policy for `anon`. Then roll back.
  - `overview_matches_the_dashboard`: 3 users, 2 buckets, 3 objects, one published table.

- [ ] **Step 5: Flows in the desktop app.** Build with a separate bundle identifier so the user's own data is untouched. Run every row on the seed (S) and the rows marked C on the real project too. Log result, evidence and any bug.

| # | Flow | On |
|---|---|---|
| 1 | Paste each string from the dashboard's Connect dialog: direct, session pooler, transaction pooler | S, C |
| 2 | Test, save, connect, disconnect, reconnect, restart the app; edit the profile without retyping the password | S, C |
| 3 | Password stored in the keychain, and in `secrets.json`; absent from `workspace.sqlite` and the logs | S |
| 4 | SSH tunnel; SSL disabled, require, enabled | S, C (SSL) |
| 5 | Sidebar scope, search, managed lock icon, disabled actions | S, C |
| 6 | Grid: filter, sort, page through 50,000 rows, foreign key sheet, copy | S, C |
| 7 | Insert, edit, delete, discard and approve in Pending Changes; a failed change stays staged | S, C |
| 8 | Create table with RLS on and off; edit columns; index, view and function create, edit, drop | S, C |
| 9 | Policies: list, drop, new from template; RLS on and off with warnings | S, C |
| 10 | Overview: all five sections, every link, publish and unpublish a table | S, C |
| 11 | SQL editor: completion, multi-statement script, error position, paging, saved query, history | S, C |
| 12 | Export in every format, ERD, metrics, activity log | S |
| 13 | Command palette, menu, `CmdOrCtrl+Alt+P`, also with focus in a SQL editor | S |
| 14 | English, Portuguese and Spanish; light and dark; a narrow window | S |

  For rows 7 to 10 on the real project, confirm the result in the Supabase dashboard with Claude in Chrome, not only in Bizzi DB.

- [ ] **Step 6: Edge cases.** Each one gets an automated test if it can have one; otherwise log a manual run.
  - Connection: password with `@ : / # % ?` both encoded and typed; string with the placeholder; host in capitals or with spaces; a username with a custom role (`limited.<ref>`); a network without IPv6 on the direct host; a paused project.
  - Lost connection: stop the container during a query, during Apply and with the overview open. Each shows an error, keeps staged changes, and reconnecting works without a restart.
  - Pool limit: open more tabs than the pool has connections. Requests wait or report an error; the app does not hang.
  - Permissions: the `limited` role; a project without `storage`; no `supabase_realtime` publication; a publication `FOR ALL TABLES`.
  - Data: identifiers with quotes, spaces, capitals and emoji; an empty `public` schema; a table with no primary key; `jsonb`, arrays, `uuid`, enums, `vector` if installed; null compared with empty string.
  - Policies: a name with quotes, a restrictive policy, several roles, no `USING`, and a policy dropped by someone else before Apply.
  - State: switch connection while the overview loads; two Supabase connections open in turn; a table dropped outside the app while its tab is open.

- [ ] **Step 7: Fix what failed.** Every bug first gets a failing test, then the fix (superpowers:systematic-debugging). Rerun Step 1, the failed row, and any row that shares its code.
- [ ] **Step 8: Independent review.** Run `/code-review high` on the branch and fix confirmed findings the same way.
- [ ] **Step 9: Fill in the parity matrix** in the spec from the log. Each gap needs a one-line reason.
- [ ] **Step 10: Clean up.** Run `teardown.sql`. Ask the user before deleting or pausing the project.
- [ ] **Step 11: Commit** — `git commit -m "test(supabase): verify flows, edge cases and regressions"`

**Exit criteria:** all suites green; every row in Steps 4 to 6 logged as passed, or as not run with the reason; no open bug that loses data, exposes a secret or blocks a flow; the user has seen the log.

---

### Task 12: Documentation and release notes

**Files:**
- Modify: `docs/adding-a-database.md`, `AGENTS.md`, `CLAUDE.md`, `README.md`, `CHANGELOG.md`, `apps/web/src/lib/content.ts`, `apps/web/src/components/sections/Databases.tsx`, `apps/web/src/locales/*/databases.ts`, `packages/i18n/src/catalogs` (engine name)
- Create: `apps/web/src/components/SupabaseLogo.tsx`

- [ ] **Step 1: Write the docs.** `adding-a-database.md` gains "Adding a platform on an existing engine": an enum variant and `EngineSpec`, a wrapper crate, a `DialectMeta` built from the family's, `hostSuffixes` and `endpointIssue`, the managed fields, and optionally `platform_overview`, with `crates/supabase` as the reference. Update the engine lists and the port 5434 seed in the other files.
- [ ] **Step 2: Add the changelog entry and web card**, then `bun run changelog:generate`. The entry says what users can do and that Edge Functions, API keys and file uploads stay in the dashboard.
- [ ] **Step 3: Run** — `bun run test && bun run build --filter=web` → PASS.
- [ ] **Step 4: Commit** — `git commit -m "docs: document Supabase support and the platform pattern"`

---

### Task 18: A Project Overview that opens at once

**Goal:** a repeat visit shows content immediately, a first visit on a 175 ms link shows the first cards in under one second once connected, and nothing jumps when data arrives.

**Files:** `crates/supabase/src/{reader,overview,session}.rs`, `crates/core` and `crates/postgres` (additive only), `packages/{core,shared}`, `apps/desktop/src-tauri/src/lib.rs`, `apps/desktop/src/lib/platformOverview.ts`, `components/PlatformView/`.

- [ ] **Fewer round trips.** A warm read takes at most 3 round trips including the pool's health check (about 8 today). Send the transaction start and limits, then the query, through the simple query protocol and pipeline them. A limit set inside the same message as the query does not apply to it, so they must be separate messages. Keep BEGIN READ ONLY, 5 s statement and 1 s lock limits, the 15 s no-answer limit, the reader's own connection, and the rollback after an error. The simple protocol reports the real error, so remove the 25P02 explanation if nothing else needs it.
- [ ] **Two groups, shown as they arrive.** `platform_overview` takes a group: `essentials` (project, auth, storage, realtime, security, extensions) and `details` (performance, api, jobs, vault; empty until Task 19). Each group is one statement with the present per-section fallback. A slow or failed `details` never delays or hides `essentials`.
- [ ] **Remember the last answer.** Keep the latest overview per connection in memory outside the component, so coming back to the tab shows it at once with "Refreshing" while a new read runs. Clear it in `forgetPreviousTarget`, on disconnect and when a connection is deleted. Never write it to disk. Buttons stay disabled until the fresh answer is in, as now.
- [ ] **Skeleton.** Replace the "Loading" line with skeleton cards in the final layout: same grid, headings visible, blocks where numbers and rows go. Follow the skeleton style already in the app, respect `prefers-reduced-motion`, one `role="status"` with the loading text for screen readers, blocks `aria-hidden`. Each group has its own skeleton.
- [ ] Tests first: round trips counted against a local proxy or statement log, limits really apply, a restricted role gets each section's own error, group independence, cache clearing, a slow old answer never replaces a new one.
- [ ] Commit: `perf(supabase): open the project overview at once`

### Task 19: The information worth seeing

**Goal:** the page answers "is my project healthy, safe and close to a limit?" without opening the dashboard. Reads only.

**Files:** `crates/supabase/src/overview.rs` (split into `overview/` by section when it helps), `docker/` Supabase seed, `platformOverview.ts`, `components/PlatformView/` (one component file per card), locales.

- [ ] **Project** (new, first, full width): project ref, region from the pooler host when known, PostgreSQL version, database size, connections used of `max_connections`, cache hit ratio since the statistics were reset (labelled so), server start time, latest migration.
- [ ] **Auth:** add new users in 7 and 30 days, unconfirmed, banned, users with a verified MFA factor, users per sign-in provider, and the 8 newest users (email or phone or "anonymous", provider, created, last sign-in, confirmed and banned badges).
- [ ] **Storage:** size per bucket, last upload, and the number of policies on `storage.objects`.
- [ ] **Security:** add tables with row security on but no policy (nobody but privileged roles can read them), and `SECURITY DEFINER` functions in `public` that `anon` or `authenticated` can run, marking those without a fixed `search_path`. Group findings by severity with a count on the card.
- [ ] **Extensions:** also the available ones, with version and comment, behind a search field.
- [ ] **Performance** (new): 5 largest tables, foreign keys without an index, indexes never used since the statistics were reset (not unique or primary), 5 statements with the most total time from `pg_stat_statements` when installed (its schema varies), and queries running longer than 30 s.
- [ ] **API** (new): statement timeout per API role (`anon`, `authenticated`, `service_role`), and the schemas the API exposes when the role setting names them; otherwise say it is set in the dashboard.
- [ ] **Scheduled jobs** (new, when `pg_cron` is installed): name, schedule, active, last run and result.
- [ ] **Vault** (new): number and names of secrets only. Never read `vault.decrypted_secrets`, and never select a secret or `encrypted_password`.
- [ ] Older projects and restricted roles lack some tables and columns: a missing optional object hides that part, it does not fail the card. Counts state when row security limits them, as now.
- [ ] Every figure has a test against the seed. No figure is estimated without saying so.
- [ ] Commit: `feat(supabase): show project health, performance and API settings in the overview`

### Task 20: Change it from the overview

**Goal:** what the database can change is changed here, through Pending Changes, with the SQL visible before it runs. Every action below was tried on a real project as `postgres` and rolled back.

**Files:** new `apps/desktop/src/lib/platformChanges.ts` with tests, `lib/ddl/` for Supabase, `schemaQueue.ts` kinds, `components/PlatformView/`, `lib/commands/`, `App.tsx`, locales.

- [ ] **Users:** confirm email, ban for a chosen time and unban (`banned_until`), sign out everywhere (delete `auth.sessions`), delete. Match on `id` only. Warn that a token already issued keeps working until it expires, and that deleting removes the rows that cascade. Delete asks for the email or id to be typed.
- [ ] **Buckets:** create (name, public, size limit, allowed types) and edit public, size limit and allowed types. Warn when a bucket becomes public. Deleting is refused by the database, so it is a dashboard button (Task 21).
- [ ] **Security:** `security_invoker = true` on a view (PostgreSQL 15+), revoke API access on a materialized view or foreign table, add a policy to a table that has none (opens the existing template), set an empty `search_path` on a function only with a warning that unqualified names in its body stop resolving.
- [ ] **Extensions:** enable (schema `extensions` unless the control file fixes one) and disable, without CASCADE, so PostgreSQL refuses when something depends on it.
- [ ] **Performance:** create the index for a foreign key through the existing New Index form, prefilled; drop an unused index through the existing drop; open a slow statement in a new SQL tab; stop a long query with `pg_cancel_backend` after a confirmation.
- [ ] **API:** statement timeout per API role, with the note that new connections pick it up.
- [ ] **Jobs:** pause and resume with `cron.alter_job`.
- [ ] Identifiers are quoted and literals escaped by the existing helpers. A change already applied shows as applied after the reload, and staging the current value withdraws the change. An UPDATE or DELETE that touches no row is reported, not shown as applied.
- [ ] Commands with menu item and shortcut per `.claude/rules/menu-and-shortcuts.md`: New Storage Bucket…, and Open Supabase Dashboard (Task 21).
- [ ] No action for: secrets and API keys (they would pass through SQL history), Auth provider settings, Edge Functions, backups, compute. Those are links.
- [ ] Commit: `feat(supabase): manage users, buckets, extensions and API limits from the overview`

### Task 21: Links that land on the right dashboard page

**Goal:** what Bizzi DB cannot do is one click away, already on the right project.

**Files:** `packages/database/src/supabase.ts` (project ref from the user or the direct host), new `apps/desktop/src/lib/supabaseLinks.ts` with tests, `src-tauri/capabilities/default.json`, `components/PlatformView/`.

- [ ] The ref comes from `<role>.<ref>` on the shared pooler or `db.<ref>.supabase.co`, must match `^[a-z0-9]{20}$`, and is never guessed. With no ref (local or self-hosted) the buttons are hidden.
- [ ] Base `https://supabase.com/dashboard/project/<ref>`. Paths, read from a real dashboard on 2026-12-22: project home (empty path); Auth `/auth/users`, `/auth/providers`, `/auth/url-configuration`, `/auth/templates`, `/auth/rate-limits`, `/auth/mfa`, `/auth/hooks`; Storage `/storage/files`, `/storage/files/settings`, `/storage/files/policies`, `/storage/s3`; Realtime `/realtime/inspector`, `/realtime/settings`; Security `/advisors/security`, `/database/roles`; Performance `/advisors/performance`, `/observability`, `/logs`, `/settings/infrastructure`; API `/integrations/data_api/overview`, `/settings/api-keys`, `/settings/jwt`; Vault `/integrations/vault/overview`; Edge Functions `/functions`, `/functions/secrets`; Project `/settings/general`, `/settings/addons`, `/database/settings`, `/database/backups/scheduled`, `/database/migrations`.
- [ ] Links that name an object (a bucket, a user) are `/storage/files/buckets/<bucket id>` and `/auth/users?show=<user id>`, with the id percent-encoded.
- [ ] Each card has a small "Open in Supabase" menu with only its own pages; an "Only in the dashboard" card holds Edge Functions, API keys, backups and compute, one line each on why.
- [ ] Opener permission: allow `https://supabase.com/dashboard/project/*` only. A test checks every built link against it.
- [ ] Commit: `feat(supabase): link the overview to the matching dashboard pages`

## Spec Coverage

| Requirement | Tasks |
|---|---|
| Available as a database type, easy to connect | 1–5 |
| Full parity with other engines | 1, 2 (reuse), 6 (conformance), 11 (matrix) |
| Auth, Storage, Realtime and other schemas recognized, accessible, manageable | 6–10 |
| Adapter architecture, no leaks into the core | 1, 2, 6 (generic fields), 9 (trait default) |
| No regressions | Global Constraints, 11 (Steps 1, 2) |
| Every flow and edge case verified on a real project | 11 |
| Extensible to other platforms | 2 (family, host suffixes), 12 (guide) |
