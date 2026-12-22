use db_core::conformance::{assert_session, ConformanceSeed};
use db_core::{
    Adapter, ConnectConfig, DatabaseDialect, DatabaseSchema, PlatformSection, QueryErrorCategory,
    QueryExecutionResult, Session, SslMode, TableSchema,
};
use db_supabase::SupabaseAdapter;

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
    ];
    for (change, undo) in changes {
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
        .platform_overview()
        .await
        .expect("overview")
        .sections;

    let auth = section(&sections, "auth");
    let auth_metrics = metrics(auth);
    assert_eq!(
        auth_metrics[..3],
        [("users", 3), ("confirmed", 2), ("anonymous", 1)]
    );
    assert_eq!(auth_metrics[3], ("sessions", 0));
    assert_eq!(auth_metrics[4].0, "signedInLast7Days");
    assert_eq!(auth_metrics[5], ("restricted", 0));
    assert!(auth.items.is_empty());

    let storage = section(&sections, "storage");
    assert_eq!(
        metrics(storage),
        [
            ("buckets", 2),
            ("publicBuckets", 1),
            ("objects", 3),
            ("totalBytes", 600),
            ("restricted", 0)
        ]
    );
    assert_eq!(
        items(storage),
        [
            "bucket -.mock-private id=mock-private,objects=1,public=false",
            "bucket -.mock-public id=mock-public,objects=2,public=true"
        ]
    );

    let realtime = section(&sections, "realtime");
    assert_eq!(
        metrics(realtime),
        [("published", 1), ("allTables", 0), ("exists", 1)]
    );
    assert_eq!(items(realtime), ["publishedTable public.todos direct=true"]);

    let security = section(&sections, "security");
    assert_eq!(metrics(security), [("openTables", 1), ("bypassViews", 1)]);
    assert_eq!(
        items(security),
        [
            "openTable public.open_notes ",
            "bypassView public.todo_titles "
        ]
    );

    let extensions = section(&sections, "extensions");
    assert_eq!(
        metrics(extensions),
        [("installed", extensions.items.len() as i64)]
    );
    assert!(
        items(extensions)
            .iter()
            .any(|item| item.starts_with("extension pg_catalog.plpgsql version=")),
        "{:?}",
        items(extensions)
    );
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
        .platform_overview()
        .await
        .expect("overview")
        .sections;
    for id in ["auth", "storage"] {
        assert_eq!(
            section(&sections, id).error,
            Some(format!("permission denied for schema {id}"))
        );
    }
    for id in ["realtime", "security", "extensions"] {
        assert_eq!(section(&sections, id).error, None, "{id}");
    }
}
