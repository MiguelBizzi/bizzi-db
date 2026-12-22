# Supabase as a first-class engine

Supabase is the fifth supported engine and the first *platform*: a hosted product on top of an engine Bizzi DB already speaks. It gets its own entry in the picker, adapter and dialect module, and reuses the PostgreSQL ones underneath. Implementation plan: `docs/superpowers/plans/2026-12-21-supabase-integration.md`.

## Brief

- Supabase is available as a database type beside PostgreSQL, MySQL, SQL Server and MongoDB, and connecting is as easy as for the others.
- Everything Bizzi DB does for its other engines works: connecting, browsing, editing data, queries, indexes, functions, import/export.
- The `auth`, `storage`, `realtime` and other Supabase schemas are recognized, accessible, inspectable and manageable.
- It follows the adapter architecture, leverages the PostgreSQL adapter, and leaks no bespoke logic into the core.
- PostgreSQL, MySQL, SQL Server and MongoDB behave exactly as before.
- Neon, PlanetScale and similar platforms can be added the same way.

## Facts the design rests on

| Fact | Source |
|---|---|
| Direct: `db.<ref>.supabase.co:5432`, user `postgres`. Shared pooler: `aws-<n>-<region>.pooler.supabase.com`, user `<role>.<ref>`, 5432 is session mode, 6543 is transaction mode. Dedicated pooler: `db.<ref>.supabase.co:6543`. | [Connecting to Postgres](https://supabase.com/docs/guides/database/connecting-to-postgres) |
| The shared pooler has no prepared statements in transaction mode. The dedicated pooler supports them. | same |
| Direct and dedicated hosts are IPv6 unless the project has the IPv4 add-on. The shared pooler is IPv4. | same |
| The pooler host cannot be derived from the project ref or region. | same |
| `require` does not verify the server. `verify-full` needs the root certificate from the dashboard. | [SSL enforcement](https://supabase.com/docs/guides/platform/ssl-enforcement) |
| In `auth`, `storage` and `realtime`, users cannot create or drop tables and functions, add indexes, or write to the three migration tables. Policies and triggers are allowed on a fixed list of tables. | [Discussion 34270](https://github.com/orgs/supabase/discussions/34270) |
| Deleting `storage.objects` rows with SQL orphans the files. | [Delete objects](https://supabase.com/docs/guides/storage/management/delete-objects) |
| A table in an exposed schema without RLS is open to any role with a grant. Views bypass RLS unless `security_invoker` is set (PostgreSQL 15+). | [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security) |
| Postgres Changes needs the table in the `supabase_realtime` publication. | [Postgres Changes](https://supabase.com/docs/guides/realtime/postgres-changes) |

`PostgresSession` prepares statements for introspection and for boolean columns, so transaction mode on the shared pooler cannot work with it.

## Decisions

1. **A dialect of its own, with a family.** `DatabaseDialect::Supabase` is a full registry entry on both sides. In TypeScript each relational dialect names its `family` (`PostgreSQL`, `MySQL`, `SQLServer`), and DDL builders and column types are looked up by family.
2. **`crates/supabase` wraps, never forks.** `SupabaseAdapter` calls `PostgresAdapter`. `SupabaseSession` holds a `Box<dyn Session>`, delegates to it, and adds what it learns through `execute`.
3. **Platform facts are generic data.** The session marks tables and routines `managed`, tables `rowsReadOnly`, and reports `rowSecurity` and `policies`. Shared UI reads those fields and capability flags, never the engine name.
4. **Transaction mode on the shared pooler is redirected.** Pasting port 6543 for a `*.pooler.supabase.com` host fills in 5432 and says so. A saved profile with 6543 is refused with the same explanation.
5. **Project Overview tab.** Auth, Storage, Realtime, Security and Extensions, from one optional `Session::platform_overview` method. A section that cannot be read says why and does not hide the others.
6. **Managed schemas are visible but out of the way.** The sidebar opens on "Your schemas". Managed objects lose the structure actions the platform refuses.
7. **Saved PostgreSQL profiles that point at Supabase are not converted.** The user can switch the type in the connection form.

## Out of scope

- Edge Functions, API keys, auth provider settings, logs, and uploading or deleting stored files. None of these live in Postgres; they need the Management or Storage API and an access token, which is a new kind of secret and an HTTP client. It deserves its own spec.
- A form for writing policies. Policies are listed, dropped, and started from a SQL template.
- Neon and PlanetScale themselves.

## Capability table and parity matrix

Evidence: **screen** means seen in the built desktop app on the local seed, with changes checked in the database. **live** means a Rust test against the seed server. **unit** means an offline test. Nothing here has run against a real Supabase project yet; the [verification log](2026-12-21-supabase-verification.md) lists what is missing.

| Capability | MongoDB | Supabase | Evidence for Supabase |
|---|---|---|---|
| Own database type in the form, switcher and menus | yes | yes | screen |
| Paste a connection string | yes | yes: pooler, direct and local | unit; screen for a local string |
| Refuses or corrects unusable endpoints | SRV and multi-host with SSH | transaction pooler, pooler user without a project ref | unit; screen in the form |
| Test, save, reconnect, restore tabs | yes | yes | screen; saving after a passed test not seen separately |
| SSH tunnel | single host only | yes, PostgreSQL's code path | not run for Supabase |
| TLS | yes | yes, on by default | unit; cloud with `Require` and with `Enabled`, which checks the server against Supabase's bundled root |
| Browse, filter, sort, page | yes | yes, PostgreSQL's code path | screen for browsing; live |
| Edit, insert, delete through Pending Changes | yes | yes; the records of stored files and of platform migrations are read-only | screen for policies, row level security, views and tables; live for rows |
| Query editor | shell commands | SQL | screen |
| Indexes | yes | yes, PostgreSQL's code path | live |
| Structure editing | validation rules | table, view and function designers | screen for tables and views |
| ERD | no, documents have none | yes | not run on screen |
| Metrics | no | yes | not run on screen |
| Export | JSON, NDJSON, CSV | CSV, JSON, Markdown, SQL | unit; saving a file not seen |
| Copy a definition | n/a | yes, with view options | unit |
| Platform schemas labelled and locked | n/a | yes | screen, live |
| Row level security and policies | n/a | yes | screen, live |
| Project Overview: Auth, Storage, Realtime, security, extensions | n/a | yes | screen, live |
| Limited database user | yes | yes, each section reports its own error | screen, live |

Edge Functions, API keys and file uploads are outside a database connection and stay in the Supabase dashboard.
