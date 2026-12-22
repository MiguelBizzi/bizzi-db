//! Runs against a throwaway Supabase project seeded with `docker/supabase/cloud/seed.sql`:
//!
//! `cargo test -p db-supabase --features cloud-tests --test cloud -- --test-threads=1`
//!
//! Every write sits in a transaction that is rolled back, or is one the server must refuse.

use std::time::{Duration, Instant};

use db_core::conformance::{assert_session, ConformanceSeed};
use db_core::{
    Adapter, ConnectConfig, DatabaseDialect, PlatformGroup, PlatformSection, QueryErrorCategory,
    QueryExecutionResult, Session, SslMode,
};
use db_supabase::{SupabaseAdapter, MANAGED_SCHEMAS};
use serde_json::{json, Value};

const POOLER_SUFFIX: &str = ".pooler.supabase.com";
const LIMIT: Duration = Duration::from_secs(16);

/// Never put the value in a message: one of these is the database password.
fn required(name: &str) -> String {
    match std::env::var(name) {
        Ok(value) if !value.trim().is_empty() => value,
        _ => panic!("set the environment variable {name} to run the cloud tests"),
    }
}

fn project_ref() -> String {
    required("TEST_SUPABASE_CLOUD_REF")
}

/// Runs before anything is sent, so the password never reaches a host that is not a pooler.
fn preflight(cfg: &ConnectConfig, project: &str) -> Result<(), &'static str> {
    if project.len() != 20 || !project.bytes().all(|b| b.is_ascii_lowercase()) {
        return Err("TEST_SUPABASE_CLOUD_REF is not 20 lowercase letters");
    }
    if !cfg.host.to_lowercase().ends_with(POOLER_SUFFIX) {
        return Err("TEST_SUPABASE_CLOUD_POOLER_HOST is not a Supabase pooler host");
    }
    if cfg.user != format!("postgres.{project}") {
        return Err("the pooler user is not postgres.<TEST_SUPABASE_CLOUD_REF>");
    }
    Ok(())
}

fn config() -> ConnectConfig {
    let project = project_ref();
    let cfg = ConnectConfig {
        dialect: DatabaseDialect::Supabase,
        host: required("TEST_SUPABASE_CLOUD_POOLER_HOST"),
        port: 5432,
        database: "postgres".into(),
        user: format!("postgres.{project}"),
        password: required("TEST_SUPABASE_CLOUD_PASSWORD"),
        ssl_mode: SslMode::Require,
        pool_size: 4,
        params: Default::default(),
    };
    if let Err(reason) = preflight(&cfg, &project) {
        panic!("refusing to run: {reason}");
    }
    cfg
}

/// The pooler picks the project from the user name, and the marker row proves that project is the
/// seeded one, so a test can never write to another.
fn verify(marker: &[Value], project: &str) -> Result<(), &'static str> {
    if marker != [json!({ "ref": project })] {
        return Err("public.bizzi_test_marker does not hold exactly TEST_SUPABASE_CLOUD_REF");
    }
    Ok(())
}

async fn guard(session: &dyn Session) {
    let marker = rows(session, "SELECT ref FROM public.bizzi_test_marker").await;
    if let Err(reason) = verify(&marker, &project_ref()) {
        panic!("refusing to run: {reason}");
    }
}

async fn connect() -> Box<dyn Session> {
    let cfg = config();
    let session = SupabaseAdapter
        .connect(&cfg)
        .await
        .expect("connect to the cloud project");
    guard(session.as_ref()).await;
    session
}

async fn rows(session: &dyn Session, sql: &str) -> Vec<Value> {
    let result = session.execute(sql, None).await.expect("execute").remove(0);
    assert_eq!(result.error, None, "{sql}");
    result.rows.unwrap_or_default()
}

/// The result of `sql`, whose effect is rolled back should the server accept it.
async fn rolled_back(session: &dyn Session, sql: &str) -> QueryExecutionResult {
    let script = format!("BEGIN; {sql}; ROLLBACK;");
    let mut results = session.execute(&script, None).await.expect("execute");
    assert_eq!(results[0].error, None, "BEGIN");
    results.swap_remove(1)
}

const PROJECT: &str = "abcdefghijklmnopqrst";

#[test]
fn nothing_is_sent_unless_host_user_and_ref_agree() {
    let check = |host: &str, user: &str, project: &str| {
        let cfg = ConnectConfig {
            dialect: DatabaseDialect::Supabase,
            host: host.into(),
            port: 5432,
            database: "postgres".into(),
            user: user.into(),
            password: String::new(),
            ssl_mode: SslMode::Require,
            pool_size: 1,
            params: Default::default(),
        };
        preflight(&cfg, project)
    };
    let pooler = "aws-0-eu-west-1.pooler.supabase.com";
    let user = format!("postgres.{PROJECT}");
    assert_eq!(check(pooler, &user, PROJECT), Ok(()));
    for host in [
        "127.0.0.1",
        "db.abcdefghijklmnopqrst.supabase.co",
        "aws-0-eu-west-1.pooler.supabase.com.example.com",
    ] {
        assert!(check(host, &user, PROJECT).is_err(), "{host}");
    }
    for other in ["postgres", "postgres.tsrqponmlkjihgfedcba"] {
        assert!(check(pooler, other, PROJECT).is_err(), "{other}");
    }
    for project in ["", "abc", "ABCDEFGHIJKLMNOPQRST", "YOUR-PROJECT-REF"] {
        let user = format!("postgres.{project}");
        assert!(check(pooler, &user, project).is_err(), "{project}");
    }
}

#[test]
fn the_guard_accepts_only_the_seeded_project() {
    let marker = |project: &str| json!({ "ref": project });
    assert_eq!(verify(&[marker(PROJECT)], PROJECT), Ok(()));
    for rows in [
        vec![],
        vec![marker("other")],
        vec![marker(PROJECT), marker("other")],
    ] {
        assert!(verify(&rows, PROJECT).is_err(), "{rows:?}");
    }
}

#[tokio::test]
async fn session_pooler_passes_conformance() {
    let session = connect().await;
    assert_session(
        session.as_ref(),
        &ConformanceSeed {
            schema: "public",
            table: "users",
            text_column: "email",
            text_like: "user",
            min_rows: 25,
            syntax_sql: "SELEC 1",
            reference_sql: "SELECT * FROM public.table_that_does_not_exist_zz",
            // An UPDATE to NULL cannot succeed, and unlike an INSERT it takes no sequence value.
            constraint_sql: "UPDATE public.users SET full_name = NULL WHERE id = 1",
            dml_sql: "BEGIN; UPDATE public.users SET full_name = full_name WHERE id = 1; ROLLBACK",
        },
    )
    .await
    .expect("supabase conformance");
}

#[tokio::test]
async fn transaction_pooler_is_refused() {
    let cfg = ConnectConfig {
        port: 6543,
        ..config()
    };
    let expected = "Use port 5432. The shared pooler's transaction mode (6543) does not support prepared statements.";
    let connect = SupabaseAdapter.connect(&cfg).await.err().expect("refused");
    let test = SupabaseAdapter
        .test_connection(&cfg)
        .await
        .expect_err("refused");
    for error in [connect.to_string(), test.to_string()] {
        assert!(error == expected, "a different refusal");
    }
}

#[tokio::test]
async fn wrong_password_and_unknown_ref_are_reported() {
    drop(connect().await);
    let good = config();
    let wrong = "bizzi-wrong-password";
    let cases = [
        (
            "wrong password",
            ConnectConfig {
                password: wrong.into(),
                ..good.clone()
            },
        ),
        (
            "unknown ref",
            ConnectConfig {
                user: "postgres.bizzinosuchprojectxx".into(),
                ..good.clone()
            },
        ),
    ];
    for (case, cfg) in cases {
        let started = Instant::now();
        let error = SupabaseAdapter
            .connect(&cfg)
            .await
            .err()
            .unwrap_or_else(|| panic!("{case}: connected"))
            .to_string();
        assert!(started.elapsed() < LIMIT, "{case}: {:?}", started.elapsed());
        for secret in [wrong, good.password.as_str()] {
            assert!(
                !error.contains(secret),
                "{case}: the error holds a password"
            );
        }
        println!("{case}: {error}");
    }
}

#[tokio::test]
async fn managed_schemas_match_the_platform() {
    let session = connect().await;
    let schemas: Vec<String> = rows(
        session.as_ref(),
        "SELECT nspname AS name FROM pg_namespace \
         WHERE nspname NOT LIKE 'pg\\_%' AND nspname <> 'information_schema' ORDER BY 1",
    )
    .await
    .iter()
    .map(|row| row["name"].as_str().expect("name").to_string())
    .collect();
    println!("schemas: {schemas:?}");
    let unknown: Vec<_> = schemas
        .iter()
        .filter(|name| *name != "public" && !MANAGED_SCHEMAS.contains(&name.as_str()))
        .collect();
    assert!(
        unknown.is_empty(),
        "missing from MANAGED_SCHEMAS: {unknown:?}"
    );
}

#[tokio::test]
async fn platform_refuses_what_the_ui_hides() {
    let session = connect().await;
    for sql in [
        "ALTER TABLE auth.users ADD COLUMN bizzi_probe int",
        "CREATE INDEX bizzi_probe ON storage.objects (version)",
        "INSERT INTO storage.migrations (id, name, hash) VALUES (-1, 'bizzi', 'bizzi')",
    ] {
        let result = rolled_back(session.as_ref(), sql).await;
        let info = result
            .error_info
            .unwrap_or_else(|| panic!("the platform accepted: {sql}"));
        assert_eq!(
            info.category,
            QueryErrorCategory::Permission,
            "{sql}: {}",
            info.message
        );
    }
}

#[tokio::test]
async fn rls_really_applies() {
    let session = connect().await;
    // The table and RLS statements are the Create Table designer's defaults for a new table.
    let script = r#"
        BEGIN;
        CREATE TABLE "public"."bizzi_rls_probe" (
          "id" bigserial NOT NULL,
          PRIMARY KEY ("id")
        );
        ALTER TABLE "public"."bizzi_rls_probe" ENABLE ROW LEVEL SECURITY;
        INSERT INTO public.bizzi_rls_probe DEFAULT VALUES;
        GRANT SELECT ON public.bizzi_rls_probe TO anon;
        SET LOCAL ROLE anon;
        SELECT count(*) AS visible FROM public.bizzi_rls_probe;
        RESET ROLE;
        CREATE POLICY bizzi_read ON public.bizzi_rls_probe FOR SELECT TO anon USING (true);
        SET LOCAL ROLE anon;
        SELECT count(*) AS visible FROM public.bizzi_rls_probe;
        ROLLBACK;
    "#;
    let results = session.execute(script, None).await.expect("execute");
    let failed = results.iter().find_map(|result| result.error.as_ref());
    assert_eq!(failed, None);
    let visible: Vec<_> = results
        .iter()
        .filter_map(|result| result.rows.as_ref()?.first()?.get("visible")?.as_i64())
        .collect();
    assert_eq!(visible, [0, 1], "before and after the policy");
    let left = rows(
        session.as_ref(),
        "SELECT count(*) AS n FROM pg_class WHERE relname = 'bizzi_rls_probe'",
    )
    .await;
    assert_eq!(left, [json!({ "n": 0 })]);
}

fn metric(sections: &[PlatformSection], id: &str, key: &str) -> i64 {
    let section = sections
        .iter()
        .find(|section| section.id == id)
        .unwrap_or_else(|| panic!("{id}"));
    assert_eq!(section.error, None, "{id}");
    section
        .metrics
        .iter()
        .find(|metric| metric.key == key)
        .unwrap_or_else(|| panic!("{id}.{key}"))
        .value
}

#[tokio::test]
async fn overview_matches_the_dashboard() {
    let sections = connect()
        .await
        .platform_overview(PlatformGroup::Essentials)
        .await
        .expect("overview")
        .sections;
    assert_eq!(metric(&sections, "auth", "users"), 3);
    assert_eq!(metric(&sections, "storage", "buckets"), 2);
    assert_eq!(metric(&sections, "storage", "objects"), 3);
    assert_eq!(metric(&sections, "realtime", "published"), 1);
    let published: Vec<_> = sections
        .iter()
        .filter(|section| section.id == "realtime")
        .flat_map(|section| &section.items)
        .map(|item| (item.schema.as_deref(), item.name.as_str()))
        .collect();
    assert_eq!(published, [(Some("public"), "todos")]);
}

/// `Enabled` checks the chain and the host name, and the overview reads on a connection of its own.
#[tokio::test]
async fn the_bundled_root_verifies_the_pooler() {
    let cfg = ConnectConfig {
        ssl_mode: SslMode::Enabled,
        ..config()
    };
    SupabaseAdapter
        .test_connection(&cfg)
        .await
        .expect("a verified test connection");
    let session = SupabaseAdapter
        .connect(&cfg)
        .await
        .expect("a verified connection");
    guard(session.as_ref()).await;
    for group in [PlatformGroup::Essentials, PlatformGroup::Details] {
        let overview = session.platform_overview(group).await.expect("overview");
        assert!(!overview.sections.is_empty());
        for section in overview.sections {
            assert_eq!(section.error, None, "{}", section.id);
        }
    }
}
