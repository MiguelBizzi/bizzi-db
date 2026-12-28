use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Duration;

use db_core::conformance::{assert_session, ConformanceSeed};
use db_core::{
    Adapter, ConnectConfig, DatabaseDialect, DatabaseSchema, PlatformGroup, PlatformSection,
    QueryErrorCategory, QueryExecutionResult, Session, SslMode, TableSchema,
};
use db_supabase::SupabaseAdapter;
use tokio::io::{AsyncReadExt, AsyncWriteExt};

/// Live tests share one server, and the fingerprint test changes what the others read.
static CATALOG: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

fn config() -> ConnectConfig {
    let var = |name: &str, default: &str| {
        std::env::var(format!("TEST_SUPABASE_{name}")).unwrap_or_else(|_| default.into())
    };
    ConnectConfig {
        dialect: DatabaseDialect::Supabase,
        host: var("HOST", "127.0.0.1"),
        port: var("PORT", "5434").parse().expect("TEST_SUPABASE_PORT"),
        database: var("DB", "postgres"),
        user: var("USER", "postgres"),
        password: var("PASSWORD", "postgres"),
        ssl_mode: SslMode::Disabled,
        pool_size: 2,
        params: Default::default(),
    }
}

async fn connect_as(cfg: &ConnectConfig) -> Box<dyn Session> {
    SupabaseAdapter
        .connect(cfg)
        .await
        .expect("connect to the Supabase seed (docker compose up -d --wait supabase)")
}

async fn connect() -> Box<dyn Session> {
    connect_as(&config()).await
}

fn table<'a>(schema: &'a DatabaseSchema, id: &str) -> &'a TableSchema {
    schema
        .tables
        .iter()
        .find(|table| table.id == id)
        .unwrap_or_else(|| panic!("{id}"))
}

async fn run(session: &dyn Session, sql: &str) -> QueryExecutionResult {
    session.execute(sql, None).await.expect("execute").remove(0)
}

/// For writes the server should refuse: one that succeeds anyway is rolled back.
async fn rolled_back(session: &dyn Session, sql: &str) -> QueryExecutionResult {
    let script = format!("BEGIN; {sql}; ROLLBACK;");
    let mut results = session.execute(&script, None).await.expect("execute");
    results.swap_remove(1)
}

async fn ddl(session: &dyn Session, sql: &str) {
    let result = run(session, sql).await;
    assert_eq!(result.error, None, "{sql}");
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn session_matches_the_shared_conformance_suite() {
    let _guard = CATALOG.lock().await;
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
            constraint_sql:
                "INSERT INTO public.users (email, full_name) VALUES ('user1@example.com', 'x')",
            dml_sql: "UPDATE public.users SET full_name = full_name WHERE id = 1",
        },
    )
    .await
    .expect("supabase conformance");
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn introspect_reads_rls_and_policies() {
    let _guard = CATALOG.lock().await;
    let schema = connect().await.introspect().await.expect("introspect");

    let todos = table(&schema, "public.todos");
    assert_eq!(todos.row_security, Some(true));
    assert_eq!(todos.managed, None);
    let policies = todos.policies.as_ref().expect("policies");
    let seen: Vec<_> = policies
        .iter()
        .map(|p| {
            (
                p.name.as_str(),
                p.command.as_str(),
                p.permissive,
                p.roles.join(","),
                p.using_expr.as_deref(),
                p.check_expr.as_deref(),
            )
        })
        .collect();
    assert_eq!(
        seen,
        [
            (
                "own rows",
                "ALL",
                true,
                "authenticated".to_string(),
                Some("(user_id = 1)"),
                Some("(user_id = 1)")
            ),
            (
                "read finished",
                "SELECT",
                true,
                "authenticated".to_string(),
                Some("done"),
                None
            ),
        ]
    );

    let notes = table(&schema, "public.open_notes");
    assert_eq!(notes.row_security, Some(false));
    assert_eq!(notes.policies, Some(Vec::new()));

    let view = table(&schema, "public.todo_titles");
    assert_eq!(view.row_security, None);
    assert_eq!(view.policies, None);
    assert_eq!(view.view_options, Some(Vec::new()));

    let users = table(&schema, "auth.users");
    assert_eq!(users.managed, Some(true));
    assert_eq!(users.rows_read_only, None);
    assert_eq!(table(&schema, "storage.objects").rows_read_only, Some(true));
    let managed = |schema_name: &str| {
        schema
            .routines
            .iter()
            .find(|routine| routine.schema == schema_name)
            .unwrap_or_else(|| panic!("a routine in {schema_name}"))
            .managed
    };
    assert_eq!(managed("extensions"), Some(true));
    assert_eq!(managed("public"), None);
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn introspect_as_limited_succeeds() {
    let _guard = CATALOG.lock().await;
    let session = connect_as(&ConnectConfig {
        user: "limited".into(),
        password: "limited".into(),
        ..config()
    })
    .await;
    let schema = session.introspect().await.expect("introspect");
    assert_eq!(table(&schema, "public.todos").row_security, Some(true));
    assert_eq!(table(&schema, "auth.users").managed, Some(true));
    assert!(session.schema_fingerprint().await.unwrap().contains(':'));
    let denied = run(session.as_ref(), "SELECT * FROM auth.users").await;
    assert_eq!(
        denied.error_info.map(|info| info.category),
        Some(QueryErrorCategory::Permission)
    );
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn fingerprint_changes_with_rls_policy_and_publication() {
    let _guard = CATALOG.lock().await;
    let session = connect().await;
    let session = session.as_ref();
    let changes = [
        (
            "ALTER TABLE public.open_notes ENABLE ROW LEVEL SECURITY",
            "ALTER TABLE public.open_notes DISABLE ROW LEVEL SECURITY",
        ),
        (
            "CREATE POLICY bizzi_probe ON public.todos FOR DELETE TO authenticated USING (done)",
            "DROP POLICY bizzi_probe ON public.todos",
        ),
        (
            "ALTER PUBLICATION supabase_realtime ADD TABLE public.open_notes",
            "ALTER PUBLICATION supabase_realtime DROP TABLE public.open_notes",
        ),
        (
            "ALTER VIEW public.todo_titles SET (security_invoker = true)",
            "ALTER VIEW public.todo_titles RESET (security_invoker)",
        ),
    ];
    for (change, undo) in changes {
        // A run that was cut off leaves the change in place. Without one, some undos are refused.
        let _ = session.execute(undo, None).await;
        let before = session.schema_fingerprint().await.expect("fingerprint");
        ddl(session, change).await;
        let after = session.schema_fingerprint().await;
        ddl(session, undo).await;
        assert_ne!(after.expect("fingerprint"), before, "{change}");
        assert_eq!(
            session.schema_fingerprint().await.expect("fingerprint"),
            before,
            "{undo}"
        );
    }
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn postgres_cannot_alter_auth_users() {
    let _guard = CATALOG.lock().await;
    let session = connect().await;
    let result = rolled_back(
        session.as_ref(),
        "ALTER TABLE auth.users ADD COLUMN bizzi_probe int",
    )
    .await;
    let info = result.error_info.expect("an error");
    assert_eq!(
        info.category,
        QueryErrorCategory::Permission,
        "{}",
        info.message
    );
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn the_seed_refuses_the_writes_the_platform_refuses() {
    let _guard = CATALOG.lock().await;
    let session = connect().await;
    for sql in [
        "DELETE FROM storage.objects",
        "DELETE FROM storage.buckets",
        "INSERT INTO storage.migrations (id, name, hash) VALUES (1, 'x', 'x')",
    ] {
        let result = rolled_back(session.as_ref(), sql).await;
        assert_eq!(
            result.error_info.map(|info| info.category),
            Some(QueryErrorCategory::Permission),
            "{sql}"
        );
    }
}

fn section<'a>(sections: &'a [PlatformSection], id: &str) -> &'a PlatformSection {
    sections
        .iter()
        .find(|section| section.id == id)
        .unwrap_or_else(|| panic!("{id}"))
}

fn metrics(section: &PlatformSection) -> Vec<(&str, i64)> {
    assert_eq!(section.error, None, "{}", section.id);
    section
        .metrics
        .iter()
        .map(|metric| (metric.key.as_str(), metric.value))
        .collect()
}

/// `kind schema.name key=value,...` for each item.
fn items(section: &PlatformSection) -> Vec<String> {
    section
        .items
        .iter()
        .map(|item| {
            let schema = item.schema.as_deref().unwrap_or("-");
            let details: Vec<_> = item
                .details
                .iter()
                .map(|(key, value)| format!("{key}={value}"))
                .collect();
            format!("{} {schema}.{} {}", item.kind, item.name, details.join(","))
        })
        .collect()
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn the_overview_reads_the_seeded_project() {
    let _guard = CATALOG.lock().await;
    let sections = connect()
        .await
        .platform_overview(PlatformGroup::Essentials)
        .await
        .expect("overview")
        .sections;

    let project = section(&sections, "project");
    assert_eq!(project.error, None);
    assert_eq!(
        items(project)[1],
        "migration -.20260102090000 title=create_todos"
    );

    let auth = section(&sections, "auth");
    assert_eq!(
        metrics(auth),
        [
            ("users", 3),
            ("confirmed", 2),
            ("unconfirmed", 0),
            ("anonymous", 1),
            ("banned", 1),
            ("mfa", 1),
            ("newLast7Days", 0),
            ("newLast30Days", 0),
            ("signedInLast7Days", 0),
            ("sessions", 0),
            ("beyondScan", 0),
            ("deleted", 0),
            ("restricted", 0)
        ]
    );
    let id = |n: u8| format!("00000000-0000-4000-8000-00000000000{n}");
    assert_eq!(
        items(auth),
        [
            "provider -.email users=1".to_string(),
            "provider -.google users=1".to_string(),
            format!(
                "user -.{0} anonymous=true,confirmed=false,createdAt=2026-01-01T12:00:00+00:00,\
                 emailConfirmed=false,id={0}",
                id(3)
            ),
            format!(
                "user -.mock2@example.com anonymous=false,bannedUntil=2099-01-01T00:00:00+00:00,\
                 confirmed=true,createdAt=2026-01-01T11:00:00+00:00,email=mock2@example.com,\
                 emailConfirmed=true,id={},provider=google",
                id(2)
            ),
            format!(
                "user -.mock1@example.com anonymous=false,confirmed=true,\
                 createdAt=2026-01-01T10:00:00+00:00,email=mock1@example.com,\
                 emailConfirmed=true,id={},lastSignInAt=2026-01-03T10:00:00+00:00,provider=email",
                id(1)
            ),
        ]
    );

    let storage = section(&sections, "storage");
    assert_eq!(
        metrics(storage),
        [
            ("buckets", 2),
            ("publicBuckets", 1),
            ("sizeLimitsKnown", 1),
            ("fileTypesKnown", 1),
            ("objects", 3),
            ("totalBytes", 600),
            ("lastUploadAt", 1_767_225_600),
            ("policies", 0),
            ("beyondScan", 0),
            ("restricted", 0)
        ]
    );
    assert_eq!(
        items(storage),
        [
            "bucket -.mock-private bytes=300,id=mock-private,\
             lastUploadAt=2026-01-01T00:00:00+00:00,objects=1,public=false",
            "bucket -.mock-public bytes=300,id=mock-public,\
             lastUploadAt=2026-01-01T00:00:00+00:00,objects=2,public=true"
        ]
    );

    let realtime = section(&sections, "realtime");
    assert_eq!(
        metrics(realtime),
        [("published", 1), ("allTables", 0), ("exists", 1)]
    );
    assert_eq!(items(realtime), ["publishedTable public.todos direct=true"]);

    let security = section(&sections, "security");
    assert_eq!(
        metrics(security),
        [
            ("openTables", 1),
            ("bypassViews", 1),
            ("unprotected", 0),
            ("noPolicyTables", 1),
            ("definerFunctions", 2)
        ]
    );
    assert_eq!(
        items(security),
        [
            "definerFunction public.count_done_todos argumentTypes=IN pg_catalog.int8,\
             arguments=owner_id bigint,\
             fixedSearchPath=true,inputTypes=pg_catalog.int8,procedure=false,roles=anon, authenticated",
            "definerFunction public.count_users argumentTypes=,arguments=,\
             fixedSearchPath=false,inputTypes=,procedure=false,roles=anon, authenticated",
            "openTable public.open_notes ",
            "bypassView public.todo_titles ",
            "noPolicyTable public.users "
        ]
    );

    let extensions = section(&sections, "extensions");
    let listed = |kind: &str| {
        extensions
            .items
            .iter()
            .filter(|item| item.kind == kind)
            .count()
    };
    assert_eq!(
        metrics(extensions),
        [
            ("installed", listed("extension") as i64),
            ("available", listed("availableExtension") as i64)
        ]
    );
    assert!(
        items(extensions)
            .iter()
            .any(|item| item.starts_with("extension pg_catalog.plpgsql ")),
        "{:?}",
        items(extensions)
    );
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn the_details_read_the_seeded_project() {
    let _guard = CATALOG.lock().await;
    let sections = connect()
        .await
        .platform_overview(PlatformGroup::Details)
        .await
        .expect("overview")
        .sections;
    let ids: Vec<_> = sections.iter().map(|section| section.id.as_str()).collect();
    assert_eq!(
        ids,
        ["performance", "api", "jobs", "vault", "auth", "storage"]
    );
    assert!(sections.iter().all(|section| section.error.is_none()));

    let performance = section(&sections, "performance");
    let of_kind = |kind: &str| -> Vec<String> {
        items(performance)
            .into_iter()
            .filter(|item| item.starts_with(kind))
            .collect()
    };
    assert_eq!(of_kind("largestTable").len(), 5);
    assert_eq!(
        of_kind("unindexedForeignKey"),
        ["unindexedForeignKey public.todos columns=[\"user_id\"],\
          constraint=todos_user_id_fkey,target=users,targetSchema=public"]
    );
    assert_eq!(of_kind("unusedIndex").len(), 1);
    assert!(of_kind("unusedIndex")[0].starts_with("unusedIndex public.todos_due_on_idx "));
    assert_eq!(section(&sections, "jobs").items.len(), 3);
    assert_eq!(section(&sections, "vault").items.len(), 2);
    // The essentials have already counted tables this small.
    for id in ["auth", "storage"] {
        let counted = metrics(section(&sections, id));
        assert!(!counted
            .iter()
            .any(|(key, _)| ["users", "objects"].contains(key)));
        assert!(counted.contains(&("beyondScan", 0)));
    }
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn the_details_as_limited_say_what_the_role_cannot_see() {
    let _guard = CATALOG.lock().await;
    let session = connect_as(&ConnectConfig {
        user: "limited".into(),
        password: "limited".into(),
        ..config()
    })
    .await;
    let sections = session
        .platform_overview(PlatformGroup::Details)
        .await
        .expect("overview")
        .sections;
    assert_eq!(sections.len(), 4);
    assert!(metrics(section(&sections, "performance")).contains(&("ownActivityOnly", 1)));
    assert_eq!(section(&sections, "api").items.len(), 5);
    for id in ["jobs", "vault"] {
        assert_eq!(metrics(section(&sections, id)), [("unreadable", 1)]);
    }
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn the_overview_as_limited_fails_only_the_closed_sections() {
    let _guard = CATALOG.lock().await;
    // One connection, so a section that left its transaction aborted would fail the next.
    let session = connect_as(&ConnectConfig {
        user: "limited".into(),
        password: "limited".into(),
        pool_size: 1,
        ..config()
    })
    .await;
    let sections = session
        .platform_overview(PlatformGroup::Essentials)
        .await
        .expect("overview")
        .sections;
    for id in ["auth", "storage"] {
        assert_eq!(
            section(&sections, id).error,
            Some(format!("permission denied for schema {id}"))
        );
    }
    for id in ["project", "realtime", "security", "extensions"] {
        assert_eq!(section(&sections, id).error, None, "{id}");
    }
    let project = metrics(section(&sections, "project"));
    assert!(!project.iter().any(|(key, _)| *key == "connections"));
}

fn admin_config() -> ConnectConfig {
    ConnectConfig {
        user: std::env::var("TEST_SUPABASE_ADMIN_USER").unwrap_or_else(|_| "supabase_admin".into()),
        pool_size: 1,
        ..config()
    }
}

/// Runs `body` against a new, empty database owned by `postgres`, and drops it even on failure.
async fn in_new_database<F>(name: &str, body: impl FnOnce(ConnectConfig) -> F)
where
    F: std::future::Future<Output = ()> + Send + 'static,
{
    // Two checkouts share the local server.
    let name = format!("{name}_{}", std::process::id());
    let admin = connect_as(&admin_config()).await;
    let drop_it = format!("DROP DATABASE IF EXISTS {name} WITH (FORCE)");
    ddl(admin.as_ref(), &drop_it).await;
    ddl(
        admin.as_ref(),
        &format!("CREATE DATABASE {name} OWNER postgres"),
    )
    .await;
    let outcome = tokio::spawn(body(ConnectConfig {
        database: name.clone(),
        ..config()
    }))
    .await;
    ddl(admin.as_ref(), &drop_it).await;
    if let Err(failed) = outcome {
        std::panic::resume_unwind(failed.into_panic());
    }
}

async fn cell(session: &dyn Session, sql: &str) -> serde_json::Value {
    let result = run(session, sql).await;
    assert_eq!(result.error, None, "{sql}");
    result.rows.expect("rows")[0]
        .as_object()
        .and_then(|row| row.values().next().cloned())
        .expect("one column")
}

async fn backend_pid(session: &dyn Session) -> i64 {
    cell(session, "SELECT pg_backend_pid()")
        .await
        .as_i64()
        .expect("pid")
}

/// Stands in for a lost connection: ends the backend `pid`, once `when` holds for it.
async fn terminate(killer: &dyn Session, pid: i64, when: &str) {
    terminate_where(killer, &format!("pid = {pid} AND {when}")).await;
}

/// Waits for a backend to match `condition`, then ends it.
async fn terminate_where(killer: &dyn Session, condition: &str) {
    let sql = format!("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE {condition}");
    for _ in 0..200 {
        if !run(killer, &sql).await.rows.expect("rows").is_empty() {
            return;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    panic!("no backend matched: {condition}");
}

/// The backend that serves the catalog reads of the session whose own backend is `user_pid`.
async fn catalog_pid(killer: &dyn Session, user_pid: i64) -> i64 {
    cell(
        killer,
        &format!(
            "SELECT pid FROM pg_stat_activity WHERE query = 'COMMIT' AND backend_start > \
             (SELECT backend_start FROM pg_stat_activity WHERE pid = {user_pid})"
        ),
    )
    .await
    .as_i64()
    .expect("pid")
}

async fn with_pool(pool_size: u32) -> Box<dyn Session> {
    connect_as(&ConnectConfig {
        pool_size,
        ..config()
    })
    .await
}

async fn one_connection() -> Box<dyn Session> {
    with_pool(1).await
}

/// Waits for the server to end every backend that matches `condition`.
async fn wait_until_gone(watcher: &dyn Session, condition: &str) {
    let sql = format!("SELECT count(*) FROM pg_stat_activity WHERE {condition}");
    for _ in 0..200 {
        if cell(watcher, &sql).await == 0 {
            return;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    panic!("still connected: {condition}");
}

const SLEEPING: &str = "state = 'active' AND query LIKE '%pg_sleep%'";

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn a_query_that_loses_its_connection_fails_and_the_next_one_reconnects() {
    let _guard = CATALOG.lock().await;
    let (session, killer) = (one_connection().await, connect().await);
    let pid = backend_pid(session.as_ref()).await;
    let (result, ()) = tokio::join!(
        run(session.as_ref(), "SELECT pg_sleep(30)"),
        terminate(killer.as_ref(), pid, SLEEPING)
    );
    assert!(result.error.is_some());
    assert_ne!(backend_pid(session.as_ref()).await, pid);
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn a_script_that_loses_its_connection_changes_nothing() {
    let _guard = CATALOG.lock().await;
    let (session, killer) = (one_connection().await, connect().await);
    let bodies = "SELECT json_agg(body ORDER BY id)::text FROM public.open_notes";
    let before = cell(session.as_ref(), bodies).await;
    let pid = backend_pid(session.as_ref()).await;
    let script =
        "BEGIN; UPDATE public.open_notes SET body = 'bizzi cut off'; SELECT pg_sleep(30); COMMIT;";
    let (results, ()) = tokio::join!(
        session.execute(script, None),
        terminate(killer.as_ref(), pid, SLEEPING)
    );
    let results = results.expect("execute");
    assert!(results.iter().any(|result| result.error.is_some()));
    assert_eq!(cell(session.as_ref(), bodies).await, before);
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn the_overview_recovers_from_a_lost_connection() {
    let _guard = CATALOG.lock().await;
    let (session, killer) = (one_connection().await, connect().await);

    let user_pid = backend_pid(session.as_ref()).await;
    session.schema_fingerprint().await.expect("fingerprint");
    let pid = catalog_pid(killer.as_ref(), user_pid).await;
    terminate(killer.as_ref(), pid, "state = 'idle'").await;
    wait_until_gone(killer.as_ref(), &format!("pid = {pid}")).await;
    let sections = session
        .platform_overview(PlatformGroup::Essentials)
        .await
        .unwrap()
        .sections;
    assert!(sections.iter().all(|section| section.error.is_none()));

    // A lock holds the combined read, and then its second attempt, long enough to cut each off.
    let locker = one_connection().await;
    ddl(locker.as_ref(), "BEGIN").await;
    ddl(
        locker.as_ref(),
        "LOCK TABLE auth.users IN ACCESS EXCLUSIVE MODE",
    )
    .await;
    let pid = catalog_pid(killer.as_ref(), user_pid).await;
    let cut_both = async {
        let waiting = "wait_event_type = 'Lock' AND query LIKE '%json_build_object(''project'', %'";
        terminate(killer.as_ref(), pid, waiting).await;
        terminate_where(killer.as_ref(), &format!("pid <> {pid} AND {waiting}")).await;
    };
    let (overview, ()) = tokio::join!(
        session.platform_overview(PlatformGroup::Essentials),
        cut_both
    );
    ddl(locker.as_ref(), "ROLLBACK").await;
    overview.expect_err("a server that keeps dropping the connection gives no answer");

    let sections = session
        .platform_overview(PlatformGroup::Essentials)
        .await
        .unwrap()
        .sections;
    assert!(sections.iter().all(|section| section.error.is_none()));
    assert_eq!(backend_pid(session.as_ref()).await, user_pid);
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn more_requests_than_the_pool_holds_wait_their_turn() {
    let _guard = CATALOG.lock().await;
    let session = one_connection().await;
    let session = session.as_ref();
    let nap = "SELECT pg_sleep(0.1)";
    let all = async {
        tokio::join!(
            run(session, nap),
            run(session, nap),
            run(session, nap),
            session.introspect(),
            session.schema_fingerprint(),
            session.platform_overview(PlatformGroup::Essentials),
        )
    };
    let (first, second, third, schema, fingerprint, overview) =
        tokio::time::timeout(Duration::from_secs(20), all)
            .await
            .expect("no request is left waiting");
    for result in [first, second, third] {
        assert_eq!(result.error, None);
    }
    assert!(!schema.expect("introspect").tables.is_empty());
    assert!(fingerprint.expect("fingerprint").contains(':'));
    let overview = overview.expect("overview");
    assert!(overview
        .sections
        .iter()
        .all(|section| section.error.is_none()));
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn a_password_with_url_characters_connects() {
    let _guard = CATALOG.lock().await;
    let admin = connect().await;
    let role = format!("bizzi_url_chars_{}", std::process::id());
    let drop_role = format!("DROP ROLE IF EXISTS {role}");
    ddl(admin.as_ref(), &drop_role).await;
    ddl(
        admin.as_ref(),
        &format!("CREATE ROLE {role} LOGIN PASSWORD 'p@:/#%?%40 x'"),
    )
    .await;
    let cfg = ConnectConfig {
        user: role,
        password: "p@:/#%?%40 x".into(),
        ..config()
    };
    let right = SupabaseAdapter.test_connection(&cfg).await;
    let decoded = SupabaseAdapter
        .test_connection(&ConnectConfig {
            password: "p@:/#%?@ x".into(),
            ..cfg
        })
        .await;
    ddl(admin.as_ref(), &drop_role).await;
    right.expect("the password is sent as typed");
    decoded.expect_err("a decoded password is another password");
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn a_drop_for_a_policy_someone_else_removed_changes_nothing() {
    let _guard = CATALOG.lock().await;
    in_new_database("bizzi_gone", |cfg| async move {
        let session = connect_as(&cfg).await;
        ddl(session.as_ref(), "CREATE TABLE public.notes (id int)").await;
        // What "Approve all" sends for these two staged changes.
        let script = "BEGIN;\n\
                      ALTER TABLE \"public\".\"notes\" ENABLE ROW LEVEL SECURITY;\n\
                      DROP POLICY \"gone\" ON \"public\".\"notes\";\n\
                      COMMIT;";
        let results = session.execute(script, None).await.expect("execute");
        assert_eq!(results.len(), 3, "nothing runs after the failed statement");
        let info = results[2].error_info.as_ref().expect("an error");
        assert_eq!(
            info.category,
            QueryErrorCategory::Reference,
            "{}",
            info.message
        );
        let schema = session.introspect().await.expect("introspect");
        assert_eq!(table(&schema, "public.notes").row_security, Some(false));
    })
    .await;
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn a_database_without_platform_schemas_loads_beside_one_that_has_them() {
    let _guard = CATALOG.lock().await;
    in_new_database("bizzi_bare", |cfg| async move {
        let (bare, seeded) = (connect_as(&cfg).await, connect().await);

        let schema = bare.introspect().await.expect("introspect");
        assert!(schema.tables.is_empty());
        bare.schema_fingerprint().await.expect("fingerprint");

        let sections = bare
            .platform_overview(PlatformGroup::Essentials)
            .await
            .expect("overview")
            .sections;
        for id in ["auth", "storage"] {
            let error = section(&sections, id).error.as_deref().expect(id);
            assert!(error.contains("does not exist"), "{error}");
        }
        assert_eq!(
            metrics(section(&sections, "realtime")),
            [("published", 0), ("allTables", 0), ("exists", 0)]
        );
        assert_eq!(
            metrics(section(&sections, "security")),
            [
                ("openTables", 0),
                ("bypassViews", 0),
                ("unprotected", 0),
                ("noPolicyTables", 0),
                ("definerFunctions", 0)
            ]
        );
        for id in ["project", "extensions"] {
            assert_eq!(section(&sections, id).error, None);
        }
        let details = bare.platform_overview(PlatformGroup::Details).await;
        let details = details.expect("details").sections;
        let ids: Vec<_> = details.iter().map(|section| section.id.as_str()).collect();
        assert_eq!(ids, ["performance", "api"]);
        assert!(details.iter().all(|section| section.error.is_none()));

        let other = seeded.introspect().await.expect("introspect");
        assert_eq!(table(&other, "public.todos").row_security, Some(true));
        assert!(bare.introspect().await.unwrap().tables.is_empty());
        let other = seeded
            .platform_overview(PlatformGroup::Essentials)
            .await
            .expect("overview");
        assert_eq!(metrics(section(&other.sections, "auth"))[0], ("users", 3));
    })
    .await;
}

const ODD_TABLE: &str = "public.\"Order \"\"Items\"\" 🚀\"";

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn odd_identifiers_types_and_policies_are_read_back() {
    let _guard = CATALOG.lock().await;
    in_new_database("bizzi_odd", |cfg| async move {
        let session = connect_as(&cfg).await;
        let session = session.as_ref();
        for sql in [
            "CREATE TYPE public.\"Mood 😀\" AS ENUM ('ok', 'not ok')".to_string(),
            format!(
                "CREATE TABLE {ODD_TABLE} (\"Unit Price\" numeric, \"Payload\" jsonb, \
                 tags text[], ref uuid, mood public.\"Mood 😀\", note text)"
            ),
            format!(
                "INSERT INTO {ODD_TABLE} VALUES \
                 (1.5, '{{\"a\": [1]}}', ARRAY['x y', 'z'], \
                  '00000000-0000-4000-8000-000000000001', 'not ok', NULL), \
                 (NULL, NULL, '{{}}', NULL, NULL, '')"
            ),
            format!("ALTER TABLE {ODD_TABLE} ENABLE ROW LEVEL SECURITY"),
            format!(
                "CREATE POLICY \"say \"\"hi\"\"\" ON {ODD_TABLE} AS RESTRICTIVE FOR SELECT \
                 TO anon, authenticated USING (note IS NULL)"
            ),
            format!("CREATE POLICY \"insert only\" ON {ODD_TABLE} FOR INSERT WITH CHECK (true)"),
            "CREATE TABLE public.\"open \"\"odd\"\" ✓\" (id int)".to_string(),
        ] {
            ddl(session, &sql).await;
        }

        let schema = session.introspect().await.expect("introspect");
        let odd = table(&schema, "public.Order \"Items\" 🚀");
        assert_eq!(
            odd.columns
                .iter()
                .map(|column| column.name.as_str())
                .collect::<Vec<_>>(),
            ["Unit Price", "Payload", "tags", "ref", "mood", "note"]
        );
        assert!(!odd
            .columns
            .iter()
            .any(|column| column.is_primary == Some(true)));
        assert_eq!(odd.row_security, Some(true));
        let policies: Vec<_> = odd
            .policies
            .as_ref()
            .expect("policies")
            .iter()
            .map(|p| {
                let mut roles = p.roles.clone();
                roles.sort();
                (
                    p.name.as_str(),
                    p.command.as_str(),
                    p.permissive,
                    roles.join(","),
                    p.using_expr.as_deref(),
                    p.check_expr.as_deref(),
                )
            })
            .collect();
        assert_eq!(
            policies,
            [
                (
                    "insert only",
                    "INSERT",
                    true,
                    "public".to_string(),
                    None,
                    Some("true")
                ),
                (
                    "say \"hi\"",
                    "SELECT",
                    false,
                    "anon,authenticated".to_string(),
                    Some("(note IS NULL)"),
                    None
                ),
            ]
        );

        let preview = session
            .preview("public", &odd.name, 10, 0, &[])
            .await
            .expect("preview");
        assert_eq!(preview.error, None);
        let rows = preview.rows.expect("rows");
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0]["Unit Price"], "1.5");
        assert_eq!(rows[0]["Payload"], "{\"a\": [1]}");
        assert_eq!(rows[0]["tags"], "{\"x y\",z}");
        assert_eq!(rows[0]["ref"], "00000000-0000-4000-8000-000000000001");
        assert_eq!(rows[0]["mood"], "not ok");
        assert_eq!(rows[0]["note"], serde_json::Value::Null);
        assert_eq!(rows[1]["note"], "");

        let sections = session
            .platform_overview(PlatformGroup::Essentials)
            .await
            .expect("overview")
            .sections;
        assert_eq!(
            items(section(&sections, "security")),
            ["openTable public.open \"odd\" ✓ "]
        );

        // The statement `accessDdl.ts` builds for that name.
        let before = session.schema_fingerprint().await.expect("fingerprint");
        ddl(
            session,
            &format!("DROP POLICY \"say \"\"hi\"\"\" ON {ODD_TABLE}"),
        )
        .await;
        assert_ne!(session.schema_fingerprint().await.unwrap(), before);

        let outside = connect_as(&cfg).await;
        let before = session.schema_fingerprint().await.expect("fingerprint");
        ddl(outside.as_ref(), &format!("DROP TABLE {ODD_TABLE}")).await;
        assert_ne!(session.schema_fingerprint().await.unwrap(), before);
        let after = session.introspect().await.expect("introspect");
        assert_eq!(after.tables.len(), 1);
        let gone = session
            .preview("public", "Order \"Items\" 🚀", 10, 0, &[])
            .await
            .expect("preview");
        assert_eq!(
            gone.error_info.map(|info| info.category),
            Some(QueryErrorCategory::Reference)
        );
    })
    .await;
}

/// What the app reads by itself while the user works.
async fn background_reads(session: &dyn Session) {
    session.schema_fingerprint().await.expect("fingerprint");
    let schema = session.introspect().await.expect("introspect");
    assert_eq!(table(&schema, "public.todos").row_security, Some(true));
    let sections = session
        .platform_overview(PlatformGroup::Essentials)
        .await
        .expect("overview")
        .sections;
    assert!(sections.iter().all(|section| section.error.is_none()));
}

const FIRST_NOTE: &str = "SELECT body FROM public.open_notes WHERE id = 1";
const EDIT_FIRST_NOTE: &str =
    "UPDATE public.open_notes SET body = 'bizzi open transaction' WHERE id = 1";
const RESTORE_FIRST_NOTE: &str = "UPDATE public.open_notes SET body = 'Mock note' WHERE id = 1";

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn background_reads_leave_an_open_transaction_to_the_user() {
    let _guard = CATALOG.lock().await;
    let outside = connect().await;
    let outside = outside.as_ref();
    ddl(outside, RESTORE_FIRST_NOTE).await;
    let begin_and_edit = format!("BEGIN; {EDIT_FIRST_NOTE}");
    for pool_size in [1, 4] {
        for (opening, ending) in [
            (vec![begin_and_edit.as_str()], "ROLLBACK"),
            (vec!["BEGIN", EDIT_FIRST_NOTE], "ROLLBACK"),
            (vec![begin_and_edit.as_str()], "COMMIT"),
        ] {
            let session = with_pool(pool_size).await;
            let session = session.as_ref();
            for sql in &opening {
                let results = session.execute(sql, None).await.expect("execute");
                assert!(results.iter().all(|result| result.error.is_none()));
                background_reads(session).await;
            }
            let during = cell(outside, FIRST_NOTE).await;
            let mine = cell(session, FIRST_NOTE).await;
            ddl(session, ending).await;
            let after = cell(outside, FIRST_NOTE).await;
            ddl(outside, RESTORE_FIRST_NOTE).await;

            let case = format!("pool of {pool_size}, {opening:?}, {ending}");
            assert_eq!(during, "Mock note", "{case}: committed too early");
            assert_eq!(mine, "bizzi open transaction", "{case}: lost");
            let expected = if ending == "COMMIT" {
                "bizzi open transaction"
            } else {
                "Mock note"
            };
            assert_eq!(after, expected, "{case}");
        }
    }
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn a_failed_overview_read_leaves_an_open_transaction_to_the_user() {
    let _guard = CATALOG.lock().await;
    for pool_size in [1, 4] {
        let session = connect_as(&ConnectConfig {
            user: "limited".into(),
            password: "limited".into(),
            pool_size,
            ..config()
        })
        .await;
        let session = session.as_ref();
        let results = session
            .execute(
                "BEGIN; CREATE TEMP TABLE bizzi_draft AS SELECT 7 AS one",
                None,
            )
            .await
            .expect("execute");
        assert!(results.iter().all(|result| result.error.is_none()));
        let sections = session
            .platform_overview(PlatformGroup::Essentials)
            .await
            .unwrap()
            .sections;
        assert!(section(&sections, "auth").error.is_some());
        assert_eq!(cell(session, "SELECT one FROM bizzi_draft").await, 7);
        ddl(session, "ROLLBACK").await;
    }
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn a_role_with_one_connection_connects_and_reads_access_as_unknown() {
    let _guard = CATALOG.lock().await;
    let admin = connect_as(&admin_config()).await;
    let role = format!("bizzi_single_{}", std::process::id());
    let drop_role = format!("DROP ROLE IF EXISTS {role}");
    ddl(admin.as_ref(), &drop_role).await;
    ddl(
        admin.as_ref(),
        &format!("CREATE ROLE {role} LOGIN PASSWORD 'single' CONNECTION LIMIT 1"),
    )
    .await;
    let cfg = ConnectConfig {
        user: role,
        password: "single".into(),
        pool_size: 1,
        ..config()
    };
    let outcome = tokio::spawn(async move {
        let session = connect_as(&cfg).await;
        let schema = session.introspect().await.expect("introspect");
        assert!(!schema.tables.is_empty());
        for table in &schema.tables {
            assert_eq!(table.row_security, None, "{}", table.id);
            assert_eq!(table.policies, None, "{}", table.id);
        }
        session.schema_fingerprint().await.expect("fingerprint");
        session
            .platform_overview(PlatformGroup::Essentials)
            .await
            .expect_err("no connection is left for the overview");
        assert_eq!(cell(session.as_ref(), "SELECT 1 AS one").await, 1);
    })
    .await;
    ddl(
        admin.as_ref(),
        &format!(
            "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename LIKE 'bizzi_single_{}'",
            std::process::id()
        ),
    )
    .await;
    ddl(admin.as_ref(), &drop_role).await;
    outcome.expect("one connection is enough to work");
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn the_catalog_connection_opens_on_first_use_and_closes_with_the_session() {
    let _guard = CATALOG.lock().await;
    let (session, watcher) = (one_connection().await, connect().await);
    let watcher = watcher.as_ref();
    let user_pid = backend_pid(session.as_ref()).await;
    let opened = format!(
        "SELECT count(*) FROM pg_stat_activity WHERE query = 'COMMIT' AND backend_start > \
         (SELECT backend_start FROM pg_stat_activity WHERE pid = {user_pid})"
    );
    assert_eq!(cell(watcher, &opened).await, 0);
    session.introspect().await.expect("introspect");
    session
        .platform_overview(PlatformGroup::Essentials)
        .await
        .expect("overview");
    let pid = catalog_pid(watcher, user_pid).await;
    assert_ne!(pid, user_pid);

    drop(session);
    wait_until_gone(watcher, &format!("pid IN ({pid}, {user_pid})")).await;
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn an_altered_table_waiting_for_its_commit_does_not_stall_the_catalog_reads() {
    let _guard = CATALOG.lock().await;
    let session = one_connection().await;
    let session = session.as_ref();
    ddl(session, "BEGIN").await;
    ddl(
        session,
        "ALTER TABLE public.todos ADD COLUMN bizzi_probe int",
    )
    .await;
    let reads = async { tokio::join!(session.introspect(), session.schema_fingerprint()) };
    let reads = tokio::time::timeout(Duration::from_secs(10), reads).await;
    ddl(session, "ROLLBACK").await;
    let (schema, fingerprint) = reads.expect("a time limit");
    let schema = schema.expect("introspect");
    assert_eq!(table(&schema, "public.todos").row_security, None);
    fingerprint.expect("fingerprint");
    let schema = session.introspect().await.expect("introspect");
    assert_eq!(table(&schema, "public.todos").row_security, Some(true));
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn a_locked_table_fails_only_its_section() {
    let _guard = CATALOG.lock().await;
    let (session, locker) = (one_connection().await, one_connection().await);
    ddl(locker.as_ref(), "BEGIN").await;
    ddl(
        locker.as_ref(),
        "LOCK TABLE auth.users IN ACCESS EXCLUSIVE MODE",
    )
    .await;
    let overview = tokio::time::timeout(
        Duration::from_secs(10),
        session.platform_overview(PlatformGroup::Essentials),
    )
    .await;
    ddl(locker.as_ref(), "ROLLBACK").await;
    let sections = overview.expect("a time limit").unwrap().sections;
    let error = section(&sections, "auth").error.as_deref().expect("auth");
    assert!(error.contains("lock timeout"), "{error}");
    assert_eq!(section(&sections, "extensions").error, None);
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn a_locked_user_table_is_left_out_of_the_performance_section() {
    let _guard = CATALOG.lock().await;
    let session = connect().await;
    for lock in [
        "LOCK TABLE public.todos IN ACCESS EXCLUSIVE MODE",
        "REINDEX INDEX public.todos_due_on_idx",
    ] {
        let locker = one_connection().await;
        ddl(locker.as_ref(), "BEGIN").await;
        ddl(locker.as_ref(), lock).await;
        let details = session.platform_overview(PlatformGroup::Details).await;
        ddl(locker.as_ref(), "ROLLBACK").await;
        let sections = details.expect("overview").sections;
        let performance = section(&sections, "performance");
        assert_eq!(performance.error, None, "{lock}");
        assert!(
            metrics(performance).contains(&("tablesSkipped", 1)),
            "{lock}"
        );
        assert!(!items(performance).iter().any(|item| item.contains("todos")));
        // Which tables they are depends on what earlier runs left for vacuum.
        let largest = items(performance)
            .iter()
            .filter(|item| item.starts_with("largestTable "))
            .count();
        assert_eq!(largest, 5, "{lock}");
    }
    let sections = session
        .platform_overview(PlatformGroup::Details)
        .await
        .unwrap()
        .sections;
    assert!(metrics(section(&sections, "performance")).contains(&("tablesSkipped", 0)));
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn a_view_keeps_its_options_through_replace_and_recreate() {
    let _guard = CATALOG.lock().await;
    in_new_database("bizzi_view", |cfg| async move {
        let session = connect_as(&cfg).await;
        let session = session.as_ref();
        ddl(session, "CREATE TABLE public.t (one int, two int)").await;
        ddl(
            session,
            "CREATE VIEW public.v WITH (security_invoker = true, check_option = local, \
             security_barrier = on) AS SELECT one FROM public.t",
        )
        .await;
        ddl(
            session,
            "CREATE MATERIALIZED VIEW public.mv WITH (fillfactor = 70) AS SELECT 1 AS one",
        )
        .await;
        let options = |schema: &DatabaseSchema, id: &str| -> Vec<(String, String)> {
            let read = table(schema, id).view_options.clone().expect("options");
            read.into_iter().map(|o| (o.name, o.value)).collect()
        };
        let before = session.introspect().await.expect("introspect");
        let expected = [
            ("check_option", "local"),
            ("security_barrier", "on"),
            ("security_invoker", "true"),
        ]
        .map(|(name, value)| (name.to_string(), value.to_string()));
        assert_eq!(options(&before, "public.v"), expected);

        // The statements `viewDdl.test.ts` expects from `viewDdl.ts` for these options.
        let with = "WITH (check_option = 'local', security_barrier = 'on', security_invoker = true)";
        for sql in [
            format!("CREATE OR REPLACE VIEW \"public\".\"v\" {with} AS\nSELECT one, two FROM public.t;"),
            format!(
                "BEGIN;\nDROP VIEW \"public\".\"v\";\n\
                 CREATE VIEW \"public\".\"v\" {with} AS\nSELECT two FROM public.t;\nCOMMIT;"
            ),
            "BEGIN;\nDROP MATERIALIZED VIEW \"public\".\"mv\";\n\
             CREATE MATERIALIZED VIEW \"public\".\"mv\" WITH (fillfactor = 70) AS\nSELECT 2 AS two;\nCOMMIT;"
                .to_string(),
        ] {
            let results = session.execute(&sql, None).await.expect("execute");
            for result in results {
                assert_eq!(result.error, None, "{sql}");
            }
            let after = session.introspect().await.expect("introspect");
            assert_eq!(options(&after, "public.v"), expected, "{sql}");
            assert_eq!(
                options(&after, "public.mv"),
                [("fillfactor".to_string(), "70".to_string())]
            );
        }
        let sections = session.platform_overview(PlatformGroup::Essentials).await.unwrap().sections;
        assert!(section(&sections, "security")
            .items
            .iter()
            .all(|item| item.name != "v"));
    })
    .await;
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn a_refused_login_shows_the_server_message_and_sqlstate() {
    let secret = "s3cret-value-never-shown";
    let wrong_password = ConnectConfig {
        password: secret.into(),
        ..config()
    };
    let unknown_database = ConnectConfig {
        database: "bizzi_no_such_database".into(),
        ..config()
    };
    let cases = [
        (
            wrong_password,
            format!(
                "FATAL 28P01: password authentication failed for user \"{}\"",
                config().user
            ),
        ),
        (
            unknown_database,
            "FATAL 3D000: database \"bizzi_no_such_database\" does not exist".to_string(),
        ),
    ];
    for (cfg, expected) in cases {
        let connect = SupabaseAdapter.connect(&cfg).await.err().unwrap();
        let test = SupabaseAdapter.test_connection(&cfg).await.unwrap_err();
        for error in [connect, test] {
            assert_eq!(error.to_string(), expected);
            assert!(!format!("{error:?}").contains(secret));
        }
    }
}

/// Forwards to the seed until it is aborted, which also cuts the connections it carries.
async fn proxy(cfg: &ConnectConfig) -> (u16, tokio::task::JoinHandle<()>) {
    let target = format!("{}:{}", cfg.host, cfg.port);
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let serving = tokio::spawn(async move {
        let mut open = tokio::task::JoinSet::new();
        while let Ok((mut client, _)) = listener.accept().await {
            let target = target.clone();
            open.spawn(async move {
                let mut server = tokio::net::TcpStream::connect(target).await.unwrap();
                let _ = tokio::io::copy_bidirectional(&mut client, &mut server).await;
            });
        }
    });
    (port, serving)
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn the_overview_says_why_a_lost_server_cannot_be_reached() {
    let _guard = CATALOG.lock().await;
    let (port, serving) = proxy(&config()).await;
    let session = connect_as(&ConnectConfig {
        host: "127.0.0.1".into(),
        port,
        ..config()
    })
    .await;
    let killer = connect().await;
    let user_pid = backend_pid(session.as_ref()).await;
    let sections = session
        .platform_overview(PlatformGroup::Essentials)
        .await
        .unwrap()
        .sections;
    assert!(sections.iter().all(|section| section.error.is_none()));
    let pid = catalog_pid(killer.as_ref(), user_pid).await;

    serving.abort();
    let _ = serving.await;
    wait_until_gone(killer.as_ref(), &format!("pid = {pid}")).await;
    let error = session
        .platform_overview(PlatformGroup::Essentials)
        .await
        .unwrap_err()
        .to_string();
    assert!(
        error.starts_with("Could not reach the server: ") && error.contains("refused"),
        "{error}"
    );
}

/// Forwards to the seed, holding each chunk for `one_way`, and counts round trips: the times the
/// client sent something after it had received an answer. Messages sent together count once.
async fn slow_proxy(
    cfg: &ConnectConfig,
    one_way: Duration,
) -> (u16, Arc<AtomicUsize>, tokio::task::JoinHandle<()>) {
    async fn pump(
        mut from: tokio::net::tcp::OwnedReadHalf,
        mut to: tokio::net::tcp::OwnedWriteHalf,
        one_way: Duration,
        seen: impl Fn() + Send + 'static,
        delivered: impl Fn(),
    ) {
        let (send, mut held) = tokio::sync::mpsc::unbounded_channel();
        tokio::spawn(async move {
            let mut chunk = vec![0; 64 * 1024];
            while let Ok(size @ 1..) = from.read(&mut chunk).await {
                seen();
                let due = tokio::time::Instant::now() + one_way;
                if send.send((due, chunk[..size].to_vec())).is_err() {
                    return;
                }
            }
        });
        while let Some((due, bytes)) = held.recv().await {
            tokio::time::sleep_until(due).await;
            delivered();
            if to.write_all(&bytes).await.is_err() {
                return;
            }
        }
    }

    let target = format!("{}:{}", cfg.host, cfg.port);
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let round_trips = Arc::new(AtomicUsize::new(0));
    let counter = round_trips.clone();
    let serving = tokio::spawn(async move {
        while let Ok((client, _)) = listener.accept().await {
            let server = tokio::net::TcpStream::connect(&target).await.unwrap();
            client.set_nodelay(true).unwrap();
            server.set_nodelay(true).unwrap();
            let (from_client, to_client) = client.into_split();
            let (from_server, to_server) = server.into_split();
            let answered = Arc::new(AtomicBool::new(true));
            let (asked, counter) = (answered.clone(), counter.clone());
            let count = move || {
                if asked.swap(false, Ordering::SeqCst) {
                    counter.fetch_add(1, Ordering::SeqCst);
                }
            };
            tokio::spawn(pump(from_client, to_server, one_way, count, || ()));
            let mark = move || answered.store(true, Ordering::SeqCst);
            tokio::spawn(pump(from_server, to_client, one_way, || (), mark));
        }
    });
    (port, round_trips, serving)
}

#[tokio::test]
#[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
async fn a_catalog_read_takes_one_round_trip() {
    let _guard = CATALOG.lock().await;
    let (port, round_trips, _serving) = slow_proxy(&config(), Duration::from_millis(20)).await;
    let (essentials, details) = (PlatformGroup::Essentials, PlatformGroup::Details);
    // A healthy group is one read; a refused one is that read, what the project has and one for
    // each section. The details leave out what the role cannot read.
    for (user, group, expected) in [
        ("postgres", essentials, 1),
        ("postgres", details, 1),
        ("limited", essentials, 8),
        ("limited", details, 1),
    ] {
        let session = connect_as(&ConnectConfig {
            host: "127.0.0.1".into(),
            port,
            user: user.into(),
            password: user.into(),
            ..config()
        })
        .await;
        let first = session.platform_overview(group).await.unwrap();
        let before = round_trips.load(Ordering::SeqCst);
        let again = session.platform_overview(group).await.unwrap();
        let taken = round_trips.load(Ordering::SeqCst) - before;
        assert_eq!(taken, expected, "{user} {group:?}");
        let state = |sections: &[PlatformSection]| -> Vec<(String, Option<String>, usize)> {
            sections
                .iter()
                .map(|section| {
                    (
                        section.id.clone(),
                        section.error.clone(),
                        section.items.len(),
                    )
                })
                .collect()
        };
        assert_eq!(state(&first.sections), state(&again.sections));
    }
}

#[tokio::test]
#[ignore = "requires local Supabase (bun run db:up)"]
async fn import_script_round_trips() {
    let _guard = CATALOG.lock().await;
    let session = connect().await;
    let scripts: serde_json::Value = serde_json::from_str(include_str!(
        "../../core/tests/fixtures/import_scripts.json"
    ))
    .expect("import_scripts.json");
    let script = |key: &str| {
        scripts["Supabase"][key]
            .as_str()
            .expect("a script")
            .to_string()
    };
    let drop_table = "DROP TABLE IF EXISTS public.import_check";
    let columns = [
        "id",
        "big",
        "amount",
        "ratio",
        "flag",
        "at",
        "name",
        "code",
        "doc",
        "data",
        "\"it's \"\"odd\"\" name\"",
        "made",
        "empty_day",
        "tags",
    ];
    let select = format!(
        "SELECT {} FROM public.import_check ORDER BY id",
        columns
            .iter()
            .enumerate()
            .map(|(i, column)| format!("'<' || {column}::text || '>' AS c{i}"))
            .collect::<Vec<_>>()
            .join(", ")
    );
    let mut results = Vec::new();
    for sql in [
        drop_table.to_string(),
        script("create"),
        script("insert"),
        select.clone(),
    ] {
        results.extend(session.execute(&sql, None).await.expect("execute"));
    }
    session.execute(drop_table, None).await.expect("drop");

    for result in &results {
        assert!(
            result.error.is_none(),
            "{}: {:?}",
            result.query,
            result.error
        );
    }
    let rows: Vec<Vec<Option<String>>> = results
        .last()
        .and_then(|result| result.rows.as_ref())
        .expect("rows")
        .iter()
        .map(|row| {
            (0..columns.len())
                .map(|i| row[format!("c{i}")].as_str().map(str::to_string))
                .collect()
        })
        .collect();
    let expected: [&[Option<&str>]; 2] = [
        &[
            Some(r#"<10>"#),
            Some(r#"<9007199254740993>"#),
            Some(r#"<12345678901234567.8901>"#),
            Some(r#"<0.001500>"#),
            Some(r#"<true>"#),
            Some(r#"<2026-03-04 05:06:07.123>"#),
            Some("<O'Brien\\ said; \\\nGO\nnext \\\r\ncr \\\rtwo \\\\\rrun \\\r\r\nbare\\\r mid \\\r\r\nlast\\\r\n>"),
            Some(r#"<\x41>"#),
            Some(r#"<{"a": "O'Brien\\", "n": 9007199254740993}>"#),
            Some(r#"<\xdeadbeef>"#),
            Some(r#"<quoted>"#),
            Some(r#"<auto>"#),
            None,
            Some(r#"<{"a b","c\"d","e\\f"}>"#),
        ],
        &[
            Some(r#"<11>"#),
            None,
            None,
            None,
            None,
            None,
            Some(r#"<GO>"#),
            None,
            None,
            None,
            None,
            Some(r#"<auto>"#),
            None,
            None,
        ],
    ];
    assert_eq!(rows.len(), expected.len());
    for (row, expected) in rows.iter().zip(expected) {
        for ((column, got), want) in columns.iter().zip(row).zip(expected) {
            assert_eq!(got.as_deref(), *want, "{column}");
        }
    }
}

#[tokio::test]
#[ignore = "requires local Supabase (bun run db:up)"]
async fn cells_round_trip() {
    let _guard = CATALOG.lock().await;
    let session = connect().await;
    if let Err(problems) =
        db_core::conformance::assert_cell_scripts(session.as_ref(), "Supabase").await
    {
        panic!("{problems}");
    }
}
