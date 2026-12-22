# Supabase verification results

Results of Task 11 of `docs/superpowers/plans/2026-12-21-supabase-integration.md`. A check that was not run says "not run" and why; it is never counted as passed.

"Seed" is the local `supabase` Docker service (PostgreSQL 17 shaped like a project, no Supabase services behind it). "Cloud" is the throwaway project.

## Step 1: automated suites

From the controller's full run at c8f4199, with all five database services up. Counts from the base commit are not recorded here.

| Check | Result |
|---|---|
| `cargo fmt --check` | passed |
| `cargo clippy --workspace --all-targets -- -D warnings` | passed |
| `bun run lint` | passed, 7 of 7 |
| Frontend tests | 2250 passed, 0 failed; 2258 after merging `main` at 190a570 |
| Rust tests including the live ones | 428 passed, 0 failed, 0 ignored |
| `cargo test -p db-desktop` | 38 passed |

## Step 2: regression tests for the other engines

| Item | Result | Evidence |
|---|---|---|
| `introspect_has_no_platform_fields`, PostgreSQL | passed | controller's full live run, on the `postgres` service |
| Same, MySQL | passed | controller's full live run |
| Same, SQL Server | passed | same |
| Same, MongoDB | passed | same |
| Existing tests against `main` | passed | 12 lines removed from existing tests: all imports, engine lists, one fixture and one call whose signature gained a connection id |
| In-app flows for the other engines | passed | build 0729a1a. PostgreSQL, MySQL, SQL Server and MongoDB: connect, browse, edit and apply a row, query, create and drop an index, quit and reopen with tabs restored. Edits and index changes checked in the database, then undone. No Supabase control appears. Export stopped at the save window |
| Failed start-up load (merged from `main`) | passed | built app: a saved connection of an unknown type shows the error with Retry, no tab or query text is lost, and Retry brings everything back |
| Workspace from the released app | not run | a workspace from an earlier build of this branch opened with its connections and tabs |

## Step 4: cloud tests (`crates/supabase/tests/cloud.rs`)

The database password was not available, so **no cloud test has run against the cloud**. The file passes `cargo clippy -p db-supabase --features cloud-tests --all-targets -- -D warnings`. To check the test code itself, an earlier version of it was run once against a scratch database on the seed server with the host, port, TLS and database changed in an uncommitted copy. That says nothing about the platform. The checks that now run before connecting were added afterwards.

Before running `docker/supabase/cloud/seed.sql`, replace `YOUR-PROJECT-REF` with the project's ref.

| Test | Result | Evidence |
|---|---|---|
| `nothing_is_sent_unless_host_user_and_ref_agree` (offline) | passed | no connection involved |
| `the_guard_accepts_only_the_seeded_project` (offline) | passed | no connection involved |
| `session_pooler_passes_conformance` | not run | no password |
| `transaction_pooler_is_refused` | passed with a dummy ref, dummy password and the unresolvable host `bizzi..pooler.supabase.com`; not run with the project's values | 1 passed; the app refuses before connecting |
| `wrong_password_and_unknown_ref_are_reported` | not run | no password |
| `managed_schemas_match_the_platform` | not run | no password |
| `platform_refuses_what_the_ui_hides` | not run | no password |
| `rls_really_applies` | not run | no password |
| `overview_matches_the_dashboard` | not run | no password |
| Missing environment variable names the variable | passed | run with none set, and with only `TEST_SUPABASE_CLOUD_REF` |
| A host that is not a pooler is refused before connecting | passed | with an unresolvable non-pooler host, all 7 connecting tests stop with "refusing to run" |
| `docker/supabase/cloud/seed.sql`, unedited | refused, nothing created (scratch database, not the cloud) | the marker's check constraint, run with `psql` |
| `docker/supabase/cloud/seed.sql`, with a ref filled in | ran on the scratch database; the Auth token columns have not been tried against the real service | 3 users and 2 buckets inserted |
| `docker/supabase/cloud/teardown.sql` | not run on the cloud | on a scratch database: refused without the marker, and removed the seeded objects with it, leaving an unrelated table |

## Step 5: flows in the desktop app

S is the seed on screen in the built app, C the cloud project. "Partly" names what was seen; the rest of that row was not.

| # | Flow | S | C | Evidence |
|---|---|---|---|---|
| 1 | Paste each string from the Connect dialog | partly | not run | A pooler string on 6543 with the placeholder password was corrected to 5432 with an empty password (browser preview); a local string connected |
| 2 | Test, save, connect, reconnect, restart, edit | partly | not run | Connect, save, quit and reopen with every tab restored, recovery after the server was stopped and started. Editing a saved profile not seen |
| 3 | Password storage and logs | not run | n/a | Covered by existing storage and redaction tests |
| 4 | SSH tunnel and SSL modes | not run | not run | The certificate and an SSH host are missing |
| 5 | Sidebar scope, search, locks, disabled actions | passed | not run | Scope, labels, locks, disabled menus, View Structure, read-only rows with the reason |
| 6 | Grid, 50,000 rows, foreign key sheet, copy | partly | not run | Browsing only |
| 7 | Pending Changes | passed | not run | Stage, undo, approve, confirm, discard; changes staged on two connections stay apart |
| 8 | Tables, columns, indexes, views, functions | partly | not run | Create and drop a table, create a view (`security_invoker` stored), edit a view (both options kept). Columns, indexes and functions not seen on Supabase |
| 9 | Policies and row level security | passed | not run | Enable, template, drop, badge; checked in the database |
| 10 | Overview | passed | not run | Counts, bucket filter, Realtime, row level security, materialized view, missing publication, limited user, server down and back |
| 11 | SQL editor | partly | not run | Queries, and an open transaction left alone for 48 s of background checks, then rolled back |
| 12 | Export, ERD, metrics, activity log | not run | n/a | The save window could not be driven by the test tool |
| 13 | Command palette, menu, shortcut | partly | n/a | Menu and shortcuts; the palette not seen |
| 14 | Languages, themes, narrow window | partly | n/a | Spanish; themes and a narrow window not seen |

## Step 6: edge cases

`session.rs`, `overview.rs`, `adapter.rs` and `endpoint.rs` are in `crates/supabase`; live tests there ran on the seed with `cargo test -p db-supabase -- --include-ignored` (44 unit and 16 session tests, 0 failed). TypeScript tests are in `apps/desktop/src/lib`. "Existing" means the test was there before this task.

### Connection

| Item | Result | Evidence |
|---|---|---|
| Password with `@ : / # % ?`, percent-encoded in a string | passed | `connectionString.test.ts` "decodes a password with URL characters" |
| Same, typed | passed | `connectionForm.test.ts` "sends a typed password as it is"; `a_password_with_url_characters_connects` (live) |
| String with the placeholder | passed, existing | `connectionString.test.ts` "a dashboard placeholder leaves the password empty" |
| Host in capitals or with spaces | passed | "checks a typed pooler host whatever its case and surrounding spaces"; "applies the host rules to a pasted host in capitals, with spaces around the string"; existing `classify_reads_the_host_whatever_its_case` |
| Custom role `limited.<ref>` | passed for parsing and endpoint rules; connecting through a real pooler not run | "keeps a custom role before the project ref", "accepts a custom role before the project ref", `the_shared_pooler_needs_the_project_ref_in_the_user` |
| No IPv6 on the direct host | message passed, existing; a real IPv4-only network not run | `an_unreached_direct_host_carries_the_ipv6_hint` |
| Paused project | not run | needs a paused cloud project; a server that never answers is covered by the existing `a_server_that_never_replies_times_out` |

### Lost connection

The container was not stopped, because it is shared. Each case ends the test's own backend with `pg_terminate_backend`. That the app keeps staged changes and shows the error on screen is not run.

| Item | Result | Evidence |
|---|---|---|
| During a query | passed (simulated); the next call reconnects | `a_query_that_loses_its_connection_fails_and_the_next_one_reconnects` |
| During Apply | passed (simulated); the transaction changes nothing | `a_script_that_loses_its_connection_changes_nothing` |
| With the overview open | passed (simulated), idle and in the middle of a section; only the cut section fails | `the_overview_recovers_from_a_lost_connection` |

### Pool limit and permissions

| Item | Result | Evidence |
|---|---|---|
| More requests than the pool has connections | passed at session level (pool of 1); more tabs in the app not run | `more_requests_than_the_pool_holds_wait_their_turn` |
| The `limited` role | passed, existing | `introspect_as_limited_succeeds`, `the_overview_as_limited_fails_only_the_closed_sections` |
| A project without `storage` | passed | `a_database_without_platform_schemas_loads_beside_one_that_has_them` |
| No `supabase_realtime` publication | passed, existing | `a_missing_publication_publishes_nothing`; `platformOverview.test.ts` "reports a missing publication and lists nothing, staged additions included" |
| A publication `FOR ALL TABLES` | passed | `a_publication_for_all_tables_is_reported`; existing "has no rows to change when every table is included" |

### Data

| Item | Result | Evidence |
|---|---|---|
| Identifiers with quotes, spaces, capitals, emoji | passed | `odd_identifiers_types_and_policies_are_read_back`; existing `accessDdl.test.ts` |
| Empty `public` schema | passed | `a_database_without_platform_schemas_loads_beside_one_that_has_them`; existing `schemaScope.test.ts` cases for a project with no tables of its own |
| Table with no primary key | reading passed; editing its rows in the app not run | `odd_identifiers_types_and_policies_are_read_back` |
| `jsonb`, arrays, `uuid`, enums | passed | same |
| `vector` | not run | the extension is not in the seed image |
| Null compared with empty string | passed | same; existing `cellCodec.test.ts` |

### Policies

| Item | Result | Evidence |
|---|---|---|
| Name with quotes | passed | `odd_identifiers_types_and_policies_are_read_back`; existing "drops a policy by its quoted name" |
| Restrictive | passed | same live test; existing "warns that dropping a restrictive policy widens access" |
| Several roles | passed | same live test |
| No `USING` | passed | same live test |
| Dropped by someone else before Apply | passed: the "Approve all" script stops at the failing `DROP POLICY`, and the row level security change before it is not kept | `a_drop_for_a_policy_someone_else_removed_changes_nothing` |

### State

| Item | Result | Evidence |
|---|---|---|
| Switch connection while the overview loads | passed, existing | `platformOverview.test.ts` "a slow response for a previous connection is ignored", "drops the content of another connection" |
| Two Supabase connections in turn | passed | `a_database_without_platform_schemas_loads_beside_one_that_has_them`; existing `schemaQueue.test.ts` "two connections with the same table" |
| Table dropped outside the app while its tab is open | schema and preview passed; the open tab on screen not run | `odd_identifiers_types_and_policies_are_read_back` |

## Known open items

- After connecting, a lost server still shows "Error occurred while creating a new object: ..." in the sidebar and queries, as on `main`. Connecting and the Project Overview give the real reason.
- Found on screen and also present on `main`: SQL Server views listed as tables, MySQL updates reporting 0 affected rows, no Pending Changes button for MongoDB, macOS changing quotes typed into cells.
- The bundled Supabase CA certificate (Task 5) is deferred until the certificate is supplied.
