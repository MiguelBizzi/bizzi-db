//! Runs the statements the Project Overview builds, as `platformDdl.test.ts` wrote them, against the
//! seed. Every one of them is rolled back.

use std::collections::HashMap;
use std::time::{Duration, Instant};

use db_core::{
    split_sql_statements, Adapter, ConnectConfig, DatabaseDialect, QueryExecutionResult, Session,
    SslMode,
};
use db_supabase::SupabaseAdapter;

const USER: &str = "00000000-0000-4000-8000-000000000001";

fn change(name: &str) -> String {
    let changes: HashMap<String, String> =
        serde_json::from_str(include_str!("changes.json")).expect("changes.json");
    changes[name].clone()
}

async fn connect(user: &str) -> Box<dyn Session> {
    let var = |name: &str, default: &str| {
        std::env::var(format!("TEST_SUPABASE_{name}")).unwrap_or_else(|_| default.into())
    };
    SupabaseAdapter
        .connect(&ConnectConfig {
            dialect: DatabaseDialect::Supabase,
            host: var("HOST", "127.0.0.1"),
            port: var("PORT", "5434").parse().expect("TEST_SUPABASE_PORT"),
            database: var("DB", "postgres"),
            user: user.into(),
            password: if user == "limited" {
                user.into()
            } else {
                var("PASSWORD", "postgres")
            },
            ssl_mode: SslMode::Disabled,
            pool_size: 1,
            params: Default::default(),
        })
        .await
        .expect("connect to the Supabase seed (docker compose up -d --wait supabase)")
}

async fn run(user: &str, setup: &str, name: &str, check: &str) -> Vec<QueryExecutionResult> {
    let script = format!(
        "BEGIN; SET LOCAL lock_timeout = '5s'; {setup}; {} {check}; ROLLBACK;",
        change(name)
    );
    let session = connect(user).await;
    session.execute(&script, None).await.expect("execute")
}

fn error(results: &[QueryExecutionResult]) -> Option<&str> {
    results.iter().find_map(|result| result.error.as_deref())
}

/// After `setup` and the change, `check` is a query for one text named `answer`.
async fn answer(user: &str, setup: &str, name: &str, check: &str) -> String {
    let check = format!("SELECT ({check})::text AS answer");
    let results = run(user, setup, name, &check).await;
    assert_eq!(error(&results), None, "{name}");
    let answer = results
        .iter()
        .filter_map(|result| result.rows.as_ref()?.first()?.get("answer"))
        .next_back()
        .unwrap_or_else(|| panic!("{name}: no answer"));
    text(answer)
}

/// The session turns digits and booleans into JSON's own.
fn text(value: &serde_json::Value) -> String {
    value.as_str().map_or_else(|| value.to_string(), Into::into)
}

const HOSTILE: &str = "$change$; COMMIT; DROP TABLE auth.users; -- ' /* $$ \"";

#[test]
fn the_splitter_keeps_the_app_scripts_whole() {
    assert_eq!(
        split_sql_statements(&change("script_hostile")),
        [
            "BEGIN",
            change("bucket_hostile").trim_end_matches(';'),
            "COMMIT"
        ]
    );
    let all = split_sql_statements(&change("script_all"));
    let starts: Vec<_> = all
        .iter()
        .map(|statement| {
            statement
                .split_whitespace()
                .take(2)
                .collect::<Vec<_>>()
                .join(" ")
        })
        .collect();
    assert_eq!(
        starts,
        [
            "BEGIN",
            "INSERT INTO",
            "DO $fn_1$",
            "ALTER ROLE",
            "NOTIFY pgrst,",
            "COMMIT"
        ]
    );
    assert_eq!(format!("{};", all[2]), change("bucket_hostile"));
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn a_hostile_bucket_id_is_only_text() {
    let id = HOSTILE.replace('\'', "''");
    let insert =
        format!("INSERT INTO storage.buckets (id, name, public) VALUES ('{id}', '{id}', false)");
    let is_public = format!("SELECT public FROM storage.buckets WHERE id = '{id}'");
    assert_eq!(
        answer("postgres", &insert, "bucket_hostile", &is_public).await,
        "true"
    );
    // The bucket does not exist, so "Approve all" fails and its other changes are undone.
    let session = connect("postgres").await;
    let results = session
        .execute(&change("script_all"), None)
        .await
        .expect("execute");
    let message = error(&results).expect("an error");
    assert!(message.contains(HOSTILE), "{message}");
    let left = "SELECT count(*)::text AS n FROM storage.buckets WHERE id = 'bizzi-plain'";
    let left = session.execute(left, None).await.expect("execute");
    assert_eq!(text(&left[0].rows.as_ref().unwrap()[0]["n"]), "0");
}

const JOBS: &str = "\
CREATE FUNCTION cron.alter_job(job_id bigint, schedule text DEFAULT NULL, command text DEFAULT NULL, \
  database text DEFAULT NULL, username text DEFAULT NULL, active boolean DEFAULT NULL) RETURNS void \
  LANGUAGE sql AS 'UPDATE cron.job SET active = $6 WHERE jobid = $1'; \
GRANT UPDATE ON cron.job TO postgres; SET LOCAL ROLE postgres";

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn users_are_confirmed_banned_signed_out_and_deleted() {
    let user = |column: &str| format!("SELECT {column} FROM auth.users WHERE id = '{USER}'");
    let unconfirmed =
        format!("UPDATE auth.users SET email_confirmed_at = NULL WHERE id = '{USER}'");
    for (setup, name, check, expected) in [
        (unconfirmed.as_str(), "confirm", user("email_confirmed_at = now()"), "true"),
        ("SELECT 1", "confirm", user("email_confirmed_at < now()"), "true"),
        ("SELECT 1", "ban", user("banned_until = now() + interval '7 days'"), "true"),
        ("SELECT 1", "ban_forever", user("banned_until > now() + interval '99 years'"), "true"),
        (
            "SELECT 1",
            "unban",
            "SELECT count(*) FROM auth.users WHERE banned_until IS NOT NULL".into(),
            "0",
        ),
        (
            &format!("INSERT INTO auth.sessions (id, user_id) SELECT gen_random_uuid(), '{USER}' FROM generate_series(1, 2)"),
            "sign_out",
            format!("SELECT count(*) FROM auth.sessions WHERE user_id = '{USER}'"),
            "0",
        ),
        (
            "SELECT 1",
            "delete",
            format!("SELECT (SELECT count(*) FROM auth.users) || ' ' || (SELECT count(*) FROM auth.identities WHERE user_id = '{USER}')"),
            "2 0",
        ),
    ] {
        assert_eq!(answer("postgres", setup, name, &check).await, expected, "{name}");
    }
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn a_change_that_finds_nothing_fails_and_undoes_the_others() {
    for name in [
        "confirm_gone",
        "ban_gone",
        "sign_out_gone",
        "delete_gone",
        "bucket_gone",
        "sign_out",
    ] {
        let script = format!(
            "BEGIN;\n{}\n{}\nCOMMIT;",
            change("bucket_create_plain"),
            change(name)
        );
        let session = connect("postgres").await;
        let results = session.execute(&script, None).await.expect("execute");
        let message = error(&results).unwrap_or_else(|| panic!("{name} passed"));
        assert!(
            message.contains("Nothing was changed: this role sees no"),
            "{message}"
        );
        let left = "SELECT count(*)::text AS n FROM storage.buckets WHERE id = 'bizzi-plain'";
        let left = session.execute(left, None).await.expect("execute");
        assert_eq!(text(&left[0].rows.as_ref().unwrap()[0]["n"]), "0", "{name}");
    }
    let results = run("supabase_admin", JOBS, "job_gone", "SELECT 1").await;
    assert!(error(&results)
        .expect("an error")
        .contains("no job with the id 99"));
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn a_row_that_row_security_hides_fails_and_a_refusal_keeps_the_servers_message() {
    let hidden = "GRANT USAGE ON SCHEMA auth, storage TO limited; \
        GRANT SELECT, UPDATE, DELETE ON auth.users, storage.buckets TO limited; \
        SET LOCAL ROLE limited";
    for name in ["confirm", "ban", "delete", "bucket_update"] {
        let results = run("supabase_admin", hidden, name, "SELECT 1").await;
        let message = error(&results).unwrap_or_else(|| panic!("{name} passed"));
        assert!(message.contains("Nothing was changed"), "{name}: {message}");
    }
    let results = run("limited", "SELECT 1", "ban", "SELECT 1").await;
    let message = error(&results).expect("an error");
    assert!(
        message.contains("permission denied for schema auth"),
        "{message}"
    );
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn buckets_are_created_and_edited() {
    let bucket = |id: &str| {
        format!(
            "SELECT concat_ws(' ', name, public, COALESCE(file_size_limit::text, 'none'), \
             COALESCE(allowed_mime_types::text, 'any')) FROM storage.buckets WHERE id = '{id}'"
        )
    };
    for (name, id, expected) in [
        (
            "bucket_create",
            "bizzi ''new''",
            "bizzi 'new' f 5242880 {image/png,image/*}",
        ),
        (
            "bucket_create_plain",
            "bizzi-plain",
            "bizzi-plain t none any",
        ),
        (
            "bucket_update",
            "mock-private",
            "mock-private t none {text/plain}",
        ),
    ] {
        assert_eq!(
            answer("postgres", "SELECT 1", name, &bucket(id)).await,
            expected
        );
    }
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn security_findings_are_fixed() {
    let options =
        "SELECT reloptions::text FROM pg_class WHERE oid = 'public.todo_titles'::regclass";
    assert_eq!(
        answer("postgres", "SELECT 1", "invoker", options).await,
        "{security_invoker=true}"
    );
    let path = |name: &str| format!("SELECT proconfig::text FROM pg_proc WHERE proname = '{name}'");
    assert_eq!(
        answer("postgres", "SELECT 1", "search_path", &path("count_users")).await,
        r#"{"search_path=\"\""}"#
    );
    assert_eq!(
        answer(
            "postgres",
            "CREATE PROCEDURE public.bizzi_proc(a int, b text) LANGUAGE sql AS 'SELECT 1'",
            "search_path_arguments",
            &path("bizzi_proc"),
        )
        .await,
        r#"{"search_path=\"\""}"#
    );
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn api_access_is_revoked_or_the_change_fails() {
    const VIEW: &str = "CREATE MATERIALIZED VIEW public.\"bizzi \"\"mv\"\"\" AS SELECT 1 AS one";
    let readers = "SELECT string_agg(rolname, ' ' ORDER BY rolname) FROM pg_roles \
        WHERE rolname IN ('anon', 'authenticated', 'service_role') \
        AND has_any_column_privilege(oid, 'public.\"bizzi \"\"mv\"\"\"', 'SELECT')";
    for grant in [
        "GRANT SELECT ON public.\"bizzi \"\"mv\"\"\" TO anon, authenticated, service_role",
        "GRANT SELECT ON public.\"bizzi \"\"mv\"\"\" TO PUBLIC, service_role",
        "GRANT SELECT (one) ON public.\"bizzi \"\"mv\"\"\" TO anon, service_role",
    ] {
        let setup = format!("{VIEW}; {grant}");
        assert_eq!(
            answer("postgres", &setup, "revoke", readers).await,
            "service_role"
        );
    }
    let others = format!(
        "GRANT CREATE ON SCHEMA public TO supabase_admin; {VIEW}; \
         GRANT SELECT ON public.\"bizzi \"\"mv\"\"\" TO postgres WITH GRANT OPTION; \
         GRANT SELECT ON public.\"bizzi \"\"mv\"\"\" TO anon; SET LOCAL ROLE postgres"
    );
    let results = run("supabase_admin", &others, "revoke", "SELECT 1").await;
    assert!(
        error(&results)
            .expect("an error")
            .contains("could still read or change public.bizzi \"mv\""),
        "{results:?}"
    );
    for privilege in ["SELECT", "INSERT", "UPDATE (one)", "DELETE"] {
        let through_a_role = format!(
            "{VIEW}; CREATE ROLE bizzi_group; GRANT bizzi_group TO anon; \
             GRANT {privilege} ON public.\"bizzi \"\"mv\"\"\" TO bizzi_group"
        );
        let results = run("postgres", &through_a_role, "revoke", "SELECT 1").await;
        let message = error(&results).unwrap_or_else(|| panic!("{privilege} passed"));
        assert!(
            message.contains("could still read or change"),
            "{privilege}: {message}"
        );
    }
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn the_right_to_run_a_function_is_revoked_or_the_change_fails() {
    let callers = |name: &str| {
        format!(
            "SELECT COALESCE(string_agg(rolname, ' ' ORDER BY rolname), 'none') \
             FROM pg_roles r, pg_proc p WHERE p.proname = '{name}' \
             AND rolname IN ('anon', 'authenticated', 'service_role') \
             AND has_function_privilege(r.oid, p.oid, 'EXECUTE')"
        )
    };
    let granted = "GRANT EXECUTE ON FUNCTION public.count_users() TO anon, service_role";
    assert_eq!(
        answer(
            "postgres",
            granted,
            "revoke_execute",
            &callers("count_users")
        )
        .await,
        "service_role"
    );
    // The other overload keeps its own right.
    let overloads =
        "CREATE PROCEDURE public.bizzi_proc(a int, b text) LANGUAGE sql AS 'SELECT 1'; \
        CREATE PROCEDURE public.bizzi_proc(a int) LANGUAGE sql AS 'SELECT 1'";
    let left = "SELECT count(*) FROM pg_proc WHERE proname = 'bizzi_proc' \
        AND has_function_privilege('anon', oid, 'EXECUTE')";
    assert_eq!(
        answer("postgres", overloads, "revoke_execute_arguments", left).await,
        "1"
    );
    let refusal = |results: &[QueryExecutionResult]| error(results).expect("an error").to_string();
    let missing = run(
        "postgres",
        "SELECT 1",
        "revoke_execute_arguments",
        "SELECT 1",
    )
    .await;
    assert!(
        refusal(&missing)
            .contains("the function public.bizzi_proc(IN a integer, IN b text) was not found"),
        "{missing:?}"
    );
    let revoked =
        "REVOKE EXECUTE ON FUNCTION public.count_users() FROM PUBLIC, anon, authenticated";
    let nothing = run("postgres", revoked, "revoke_execute", "SELECT 1").await;
    assert!(
        refusal(&nothing).contains("neither anon nor authenticated could run public.count_users()"),
        "{nothing:?}"
    );
    let others = "GRANT CREATE ON SCHEMA public TO supabase_admin; \
        CREATE PROCEDURE public.bizzi_proc(a int, b text) LANGUAGE sql AS 'SELECT 1'; \
        GRANT EXECUTE ON PROCEDURE public.bizzi_proc(int, text) TO postgres WITH GRANT OPTION; \
        SET LOCAL ROLE postgres";
    let results = run(
        "supabase_admin",
        others,
        "revoke_execute_arguments",
        "SELECT 1",
    )
    .await;
    assert!(
        error(&results)
            .expect("an error")
            .contains("could still run public.bizzi_proc(IN a integer, IN b text)"),
        "{results:?}"
    );
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn a_function_is_found_whatever_the_search_path() {
    // Without its schema, `bizzi_kind` would name the type of the other function in one of the paths.
    let typed = "CREATE TYPE extensions.bizzi_kind AS ENUM ('a'); \
        CREATE TYPE public.bizzi_kind AS ENUM ('a'); \
        CREATE FUNCTION public.\"bizzi typed\"(a extensions.bizzi_kind, b int[]) RETURNS int \
          LANGUAGE sql AS 'SELECT 1'; \
        CREATE FUNCTION public.\"bizzi typed\"(a public.bizzi_kind, b int[]) RETURNS int \
          LANGUAGE sql AS 'SELECT 1'";
    for path in ["''", "public", "extensions, public"] {
        let setup = format!("{typed}; SET LOCAL search_path = {path}");
        for (name, changed) in [
            (
                "revoke_execute_typed",
                "NOT has_function_privilege('anon', oid, 'EXECUTE')",
            ),
            ("search_path_typed", "proconfig IS NOT NULL"),
        ] {
            let check = format!(
                "SELECT string_agg((SELECT typnamespace::regnamespace::text FROM pg_type t \
                   WHERE t.oid = proargtypes[0]), ' ') \
                 FROM pg_proc WHERE proname = 'bizzi typed' AND {changed}"
            );
            let schema = answer("supabase_admin", &setup, name, &check).await;
            assert_eq!(schema, "extensions", "{name} with {path}");
        }
    }
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn a_procedure_is_told_from_one_that_differs_in_an_out_argument() {
    let setup = "CREATE PROCEDURE public.bizzi_out(IN a int, OUT b text) \
          LANGUAGE sql AS 'SELECT ''x'''; \
        CREATE PROCEDURE public.bizzi_out(IN a int, IN b text) LANGUAGE sql AS 'SELECT 1'";
    for (change, changed) in [
        (
            "revoke_execute",
            "NOT has_function_privilege('anon', oid, 'EXECUTE')",
        ),
        ("search_path", "proconfig IS NOT NULL"),
    ] {
        let check = format!(
            "SELECT string_agg(pg_get_function_identity_arguments(oid), '; ') \
             FROM pg_proc WHERE proname = 'bizzi_out' AND {changed}"
        );
        for (name, arguments) in [
            ("out", "IN a integer, OUT b text"),
            ("without_out", "IN a integer, IN b text"),
        ] {
            let found = answer("supabase_admin", setup, &format!("{change}_{name}"), &check).await;
            assert_eq!(found, arguments, "{change}");
        }
    }
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn an_extension_is_updated_to_its_newest_version() {
    let newest = "SELECT installed_version = default_version FROM pg_available_extensions WHERE name = 'ltree'";
    let old = "CREATE EXTENSION ltree SCHEMA extensions VERSION '1.1'";
    assert_eq!(
        answer("postgres", old, "extension_create_fixed", newest).await,
        "false"
    );
    assert_eq!(
        answer("postgres", old, "extension_update", newest).await,
        "true"
    );
    let current = "CREATE EXTENSION ltree SCHEMA extensions VERSION '1.3'";
    let results = run("postgres", current, "extension_update", "SELECT 1").await;
    assert!(
        error(&results)
            .expect("an error")
            .contains("the extension ltree 1.3 is already installed"),
        "{results:?}"
    );
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn extensions_are_created_and_dropped_unless_something_depends_on_them() {
    let schema = |name: &str| {
        format!("SELECT COALESCE((SELECT extnamespace::regnamespace::text FROM pg_extension WHERE extname = '{name}'), 'none')")
    };
    let ltree = "CREATE EXTENSION ltree SCHEMA extensions";
    for (setup, name, extension, expected) in [
        ("SELECT 1", "extension_create", "ltree", "extensions"),
        ("SELECT 1", "extension_create_fixed", "uuid-ossp", "public"),
        (ltree, "extension_drop", "ltree", "none"),
    ] {
        assert_eq!(
            answer("postgres", setup, name, &schema(extension)).await,
            expected
        );
    }
    let used = format!("{ltree}; CREATE TABLE public.bizzi_tree (path extensions.ltree)");
    let results = run("postgres", &used, "extension_drop", "SELECT 1").await;
    assert!(error(&results)
        .expect("an error")
        .contains("other objects depend on it"));
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn a_role_gets_a_time_limit_none_or_the_inherited_one() {
    let limit = "SELECT COALESCE((SELECT string_agg(setting, ',') FROM pg_roles, unnest(rolconfig) setting \
        WHERE rolname = 'anon' AND setting LIKE 'statement_timeout%'), 'none')";
    // Supabase gives postgres this right, and the seed does not.
    let as_postgres = "GRANT anon TO postgres WITH ADMIN OPTION; SET LOCAL ROLE postgres";
    for (name, expected) in [
        ("timeout", "statement_timeout=12s"),
        ("timeout_ms", "statement_timeout=1500ms"),
        ("timeout_none", "statement_timeout=0"),
        ("timeout_reset", "none"),
    ] {
        assert_eq!(
            answer("supabase_admin", as_postgres, name, limit).await,
            expected
        );
    }
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn jobs_are_paused_and_resumed() {
    for (name, id, expected) in [("job_pause", 2, "false"), ("job_resume", 3, "true")] {
        let active = format!("SELECT active FROM cron.job WHERE jobid = {id}");
        assert_eq!(
            answer("supabase_admin", JOBS, name, &active).await,
            expected
        );
    }
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn only_the_query_that_was_listed_is_stopped() {
    let sleeper = connect("postgres").await;
    let other = connect("postgres").await;
    let nap = format!("SELECT pg_sleep(20), 'bizzi stop {}'", std::process::id());
    let stop = async {
        // The text is listed while the statement is still being prepared, when a cancel can be lost.
        let condition = format!(
            "wait_event = 'PgSleep' AND query LIKE '{}%'",
            nap.replace('\'', "''")
        );
        let listed = format!(
            "SELECT pid::text AS pid, \
             to_json(date_trunc('second', query_start))#>>'{{}}' AS started \
             FROM pg_stat_activity WHERE {condition}"
        );
        let started = Instant::now();
        let row = loop {
            let results = other.execute(&listed, None).await.expect("execute");
            assert_eq!(error(&results), None);
            if let Some(row) = results[0].rows.as_ref().and_then(|rows| rows.first()) {
                break row.clone();
            }
            assert!(
                started.elapsed() < Duration::from_secs(10),
                "no backend matched: {condition}"
            );
            tokio::time::sleep(Duration::from_millis(20)).await;
        };
        let mut stopped = Vec::new();
        for started in [
            "2026-01-02T03:00:00+00:00",
            row["started"].as_str().unwrap(),
        ] {
            let sql = change("cancel")
                .replace("pid = 0", &format!("pid = {}", text(&row["pid"])))
                .replace("2026-01-02T03:00:00+00:00", started);
            let results = other.execute(&sql, None).await.expect("execute");
            assert_eq!(error(&results), None);
            let rows = results[0].rows.clone().unwrap_or_default();
            stopped.push(rows.first().map(|row| text(&row["stopped"])));
        }
        stopped
    };
    let (slept, stopped) = tokio::join!(sleeper.execute(&nap, None), stop);
    assert_eq!(stopped, [None, Some("true".to_string())]);
    let slept = slept.expect("execute");
    assert!(error(&slept)
        .expect("cancelled")
        .contains("canceling statement due to user request"));
}
