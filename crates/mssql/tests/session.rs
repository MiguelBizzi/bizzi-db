use db_core::conformance::{assert_session, ConformanceSeed};
use db_core::{Adapter, ConnectConfig, DatabaseDialect, Session, SqlDialect, SslMode};
use db_mssql::{MssqlAdapter, TSqlSql};

async fn schema_lock() -> tokio::sync::MutexGuard<'static, ()> {
    static LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    LOCK.lock().await
}

fn config(database: Option<&str>) -> ConnectConfig {
    let port = std::env::var("TEST_MSSQL_PORT")
        .ok()
        .and_then(|value| value.parse().ok())
        .unwrap_or(1434);
    let database = database
        .map(str::to_string)
        .or_else(|| std::env::var("TEST_MSSQL_DB").ok())
        .unwrap_or_else(|| "shop".into());
    ConnectConfig {
        dialect: DatabaseDialect::SQLServer,
        host: std::env::var("TEST_MSSQL_HOST").unwrap_or_else(|_| "127.0.0.1".into()),
        port,
        database,
        user: std::env::var("TEST_MSSQL_USER").unwrap_or_else(|_| "sa".into()),
        password: std::env::var("TEST_MSSQL_PASSWORD").unwrap_or_else(|_| "Mssql_dev_1".into()),
        ssl_mode: SslMode::Disabled,
        pool_size: 2,
        params: Default::default(),
    }
}

async fn connect(database: Option<&str>) -> Box<dyn Session> {
    MssqlAdapter
        .connect(&config(database))
        .await
        .expect("connect to local SQL Server (bun run db:up)")
}

fn row_count(result: &db_core::QueryExecutionResult) -> usize {
    result.rows.as_ref().map(|rows| rows.len()).unwrap_or(0)
}

#[tokio::test]
#[ignore = "requires local SQL Server (bun run db:up)"]
async fn session_matches_the_shared_conformance_suite() {
    let _guard = schema_lock().await;
    let session = connect(None).await;
    assert_session(
        session.as_ref(),
        &ConformanceSeed {
            schema: "dbo",
            table: "users",
            text_column: "email",
            text_like: "user",
            min_rows: 1200,
            syntax_sql: "SELECT 1 FROM",
            reference_sql: "SELECT * FROM dbo.table_that_does_not_exist_zz",
            constraint_sql:
                "INSERT INTO dbo.users (organization_id, email, full_name) VALUES (1, NULL, N'x')",
            dml_sql: "UPDATE dbo.users SET full_name = full_name WHERE id = 1",
        },
    )
    .await
    .expect("conformance");
}

#[tokio::test]
#[ignore = "requires local SQL Server (bun run db:up)"]
async fn go_runs_each_batch() {
    let _guard = schema_lock().await;
    let session = connect(None).await;
    let results = session
        .execute("SELECT 1 AS n\nGO\nSELECT 2 AS n", None)
        .await
        .expect("execute");
    assert_eq!(results.len(), 2);
    assert!(results.iter().all(|result| result.error.is_none()));
    assert_eq!(row_count(&results[0]), 1);
    assert_eq!(row_count(&results[1]), 1);
}

#[tokio::test]
#[ignore = "requires local SQL Server (bun run db:up)"]
async fn xact_abort_rolls_the_batch_back() {
    let _guard = schema_lock().await;
    let session = connect(None).await;
    let _ = session
        .execute(
            "DELETE FROM dbo.organizations WHERE slug = N'rollback-seed'",
            None,
        )
        .await;
    let results = session
        .execute(
            "SET XACT_ABORT ON; BEGIN TRANSACTION; INSERT INTO dbo.organizations (name, slug) VALUES (N'rollback', N'rollback-seed'); SELECT 1/0; COMMIT TRANSACTION;",
            None,
        )
        .await
        .expect("execute");
    assert!(results.iter().any(|result| result.error.is_some()));
    let left = session
        .execute(
            "SELECT slug FROM dbo.organizations WHERE slug = N'rollback-seed'",
            None,
        )
        .await
        .expect("select");
    assert!(left[0].error.is_none());
    assert_eq!(row_count(&left[0]), 0);
}

#[tokio::test]
#[ignore = "requires local SQL Server (bun run db:up)"]
async fn identity_insert_accepts_an_explicit_value() {
    let _guard = schema_lock().await;
    let session = connect(None).await;
    let _ = session
        .execute(
            "DELETE FROM sales.shipments WHERE id = 4242; SET IDENTITY_INSERT sales.shipments ON; DELETE FROM sales.shipments WHERE id = 4242; SET IDENTITY_INSERT sales.shipments OFF;",
            None,
        )
        .await;
    let inserted = session
        .execute(
            "SET IDENTITY_INSERT sales.shipments ON; INSERT INTO sales.shipments (id, order_id, line_no) VALUES (4242, 1, 1); SET IDENTITY_INSERT sales.shipments OFF;",
            None,
        )
        .await
        .expect("insert");
    assert!(
        inserted.iter().all(|result| result.error.is_none()),
        "{inserted:?}"
    );
    let found = session
        .execute("SELECT id FROM sales.shipments WHERE id = 4242", None)
        .await
        .expect("select");
    assert_eq!(row_count(&found[0]), 1);
}

#[tokio::test]
#[ignore = "requires local SQL Server (bun run db:up)"]
async fn pages_order_by_cte_and_duplicate_columns() {
    let _guard = schema_lock().await;
    let session = connect(None).await;
    let ordered = session
        .query_page("SELECT email FROM dbo.users ORDER BY id", 2, 0, true)
        .await
        .expect("order by");
    assert!(ordered.error.is_none(), "{:?}", ordered.error);
    assert_eq!(row_count(&ordered), 2);

    let cte = session
        .query_page(
            "WITH people AS (SELECT email FROM dbo.users) SELECT email FROM people",
            3,
            0,
            false,
        )
        .await
        .expect("cte");
    assert!(cte.error.is_none(), "{:?}", cte.error);
    assert_eq!(row_count(&cte), 3);

    let duplicated = session
        .query_page("SELECT id, id FROM dbo.users", 4, 0, false)
        .await
        .expect("duplicate columns");
    assert!(duplicated.error.is_none(), "{:?}", duplicated.error);
    assert_eq!(row_count(&duplicated), 4);
}

#[tokio::test]
#[ignore = "requires local SQL Server (bun run db:up)"]
async fn pages_the_large_events_table() {
    let _guard = schema_lock().await;
    let session = connect(None).await;
    let page = session
        .query_page("SELECT n FROM dbo.events ORDER BY n", 10, 199990, true)
        .await
        .expect("page");
    assert!(page.error.is_none(), "{:?}", page.error);
    assert_eq!(row_count(&page), 10);
    assert!(page.total_rows.unwrap_or(0) >= 200_000);
}

#[tokio::test]
#[ignore = "requires local SQL Server (bun run db:up)"]
async fn a_paging_wrapper_error_still_returns_one_page() {
    let _guard = schema_lock().await;
    let session = connect(None).await;
    let page = session
        .query_page(
            "SELECT n FROM (VALUES (1),(2),(3),(4),(5)) AS v(n) OPTION (FAST 1)",
            2,
            0,
            false,
        )
        .await
        .expect("page");
    assert!(page.error.is_none(), "{:?}", page.error);
    assert_eq!(page.page_size, Some(2));
    assert_eq!(row_count(&page), 2);
}

#[tokio::test]
#[ignore = "requires local SQL Server (bun run db:up)"]
async fn introspection_sees_the_seed_and_not_the_other_database() {
    let _guard = schema_lock().await;
    let session = connect(None).await;
    let schema = session.introspect().await.expect("introspect");
    let names: Vec<_> = schema
        .tables
        .iter()
        .map(|table| format!("{}.{}", table.schema, table.name))
        .collect();
    for expected in [
        "dbo.users",
        "dbo.active_users",
        "sales.orders",
        "dbo.events",
        "hr.employees",
    ] {
        assert!(
            names.iter().any(|name| name == expected),
            "missing {expected}"
        );
    }
    assert!(!names.iter().any(|name| name.contains("reports")));

    let users = schema
        .tables
        .iter()
        .find(|table| table.schema == "dbo" && table.name == "users")
        .expect("users");
    assert!(users
        .columns
        .iter()
        .any(|column| column.name == "id" && column.identity.is_some()));
    assert!(users
        .columns
        .iter()
        .any(|column| column.name == "row_version"));
    assert!(users
        .indexes
        .iter()
        .any(|index| index.name == "ix_users_active"));
    let shipments = schema
        .tables
        .iter()
        .find(|table| table.schema == "sales" && table.name == "shipments")
        .expect("shipments");
    let order_id = shipments
        .columns
        .iter()
        .find(|column| column.name == "order_id")
        .expect("order_id");
    assert_eq!(
        order_id
            .foreign_key
            .as_ref()
            .and_then(|fk| fk.on_update.as_deref()),
        Some("CASCADE")
    );

    let kinds: Vec<_> = schema
        .routines
        .iter()
        .map(|routine| routine.name.clone())
        .collect();
    assert!(kinds.iter().any(|name| name == "touch_user"));
    assert!(kinds.iter().any(|name| name == "twice"));
    assert!(kinds.iter().any(|name| name == "order_ids"));
    assert!(kinds.iter().any(|name| name == "order_list"));

    let proc = schema
        .routines
        .iter()
        .find(|routine| routine.name == "touch_user")
        .expect("proc");
    let source = session
        .routine_source("dbo", &proc.oid)
        .await
        .expect("source");
    assert!(source.definition.to_lowercase().contains("procedure"));

    let other = connect(Some("analytics")).await;
    let analytics = other.introspect().await.expect("analytics");
    assert!(analytics.tables.iter().any(|table| table.name == "reports"));
    assert!(!analytics.tables.iter().any(|table| table.name == "users"));
}

#[tokio::test]
#[ignore = "requires local SQL Server (bun run db:up)"]
async fn a_failed_script_does_not_leave_identity_insert_on_the_pool() {
    let _guard = schema_lock().await;
    let session = connect(None).await;
    let failed = session
        .execute(
            "SET IDENTITY_INSERT dbo.users ON; INSERT INTO dbo.users (id, organization_id, email, full_name) VALUES (1, 1, N'not-an-email', N'x');",
            None,
        )
        .await
        .expect("execute");
    assert!(failed.iter().any(|result| result.error.is_some()));

    let next = session
        .execute(
            "SET IDENTITY_INSERT sales.shipments ON; SET IDENTITY_INSERT sales.shipments OFF; SELECT 1 AS ok;",
            None,
        )
        .await
        .expect("next");
    assert!(next.iter().all(|result| result.error.is_none()), "{next:?}");
}

#[tokio::test]
#[ignore = "requires local SQL Server (bun run db:up)"]
async fn reset_clears_xact_abort() {
    let _guard = schema_lock().await;
    let session = connect(None).await;
    session
        .execute("SET XACT_ABORT ON; SELECT 1 AS n;", None)
        .await
        .expect("set");
    let options = session
        .execute(
            "SELECT CASE WHEN (16384 & @@OPTIONS) = 16384 THEN 1 ELSE 0 END AS xact_abort",
            None,
        )
        .await
        .expect("options");
    assert!(options[0].error.is_none(), "{:?}", options[0].error);
    let value = options[0]
        .rows
        .as_ref()
        .and_then(|rows| rows.first())
        .and_then(|row| row.get("xact_abort"))
        .and_then(|value| value.as_i64());
    assert_eq!(value, Some(0));
}

/// Every object key in the serialized schema, at any depth.
fn json_keys(value: &serde_json::Value, keys: &mut std::collections::BTreeSet<String>) {
    match value {
        serde_json::Value::Object(map) => {
            for (key, value) in map {
                keys.insert(key.clone());
                json_keys(value, keys);
            }
        }
        serde_json::Value::Array(items) => items.iter().for_each(|item| json_keys(item, keys)),
        _ => {}
    }
}

#[tokio::test]
#[ignore = "requires local SQL Server (bun run db:up)"]
async fn introspect_has_no_platform_fields() {
    let _guard = schema_lock().await;
    let schema = connect(None).await.introspect().await.expect("introspect");
    assert!(!schema.tables.is_empty());
    let mut keys = Default::default();
    json_keys(
        &serde_json::to_value(&schema).expect("serialize"),
        &mut keys,
    );
    for field in [
        "managed",
        "rowsReadOnly",
        "rowSecurity",
        "policies",
        "viewOptions",
    ] {
        assert!(!keys.contains(field), "{field}");
    }
}

/// The query's column names, the row keys sent when a name repeats, and the first row's values.
fn first_row(result: &db_core::QueryExecutionResult) -> serde_json::Value {
    assert!(result.error.is_none(), "{:?}", result.error);
    let sent = serde_json::to_value(result).expect("serialize");
    let row = sent["rows"][0].as_object().expect("one row");
    let keys = sent["columnKeys"].as_array().or(sent["columns"].as_array());
    let values: Vec<_> = keys
        .expect("columns")
        .iter()
        .map(|key| row[key.as_str().expect("text key")].clone())
        .collect();
    serde_json::json!([sent["columns"], sent["columnKeys"], values])
}

#[tokio::test]
#[ignore = "requires local SQL Server (bun run db:up)"]
async fn repeated_and_unnamed_columns_keep_their_own_values() {
    let session = connect(None).await;
    let cases = [
        (
            "SELECT a.id, b.id, b.name FROM (SELECT 1 AS id) a JOIN (SELECT 2 AS id, 'x' AS name) b ON 1 = 1",
            serde_json::json!([["id", "id", "name"], ["id", "id (2)", "name"], [1, 2, "x"]]),
        ),
        (
            "SELECT 1 AS id, 2 AS name",
            serde_json::json!([["id", "name"], null, [1, 2]]),
        ),
        (
            "SELECT 1, 2",
            serde_json::json!([["", ""], ["#1", "#2"], [1, 2]]),
        ),
        (
            "SELECT 1",
            serde_json::json!([[""], null, [1]]),
        ),
    ];
    for (sql, expected) in cases {
        let executed = session.execute(sql, None).await.expect("execute");
        let paged_script = session.execute(sql, Some(10)).await.expect("execute paged");
        let paged = session
            .query_page(sql, 10, 0, true)
            .await
            .expect("query page");
        for result in [&executed[0], &paged_script[0], &paged] {
            assert_eq!(first_row(result), expected, "{sql}");
        }
    }
}

#[tokio::test]
#[ignore = "requires local SQL Server (bun run db:up)"]
async fn a_later_result_set_keeps_its_own_columns() {
    let session = connect(None).await;
    let results = session
        .execute("EXEC sp_executesql N'SELECT 1 AS a; SELECT 2, 3'", None)
        .await
        .expect("execute");
    assert_eq!(
        serde_json::to_value(&results[0].rows).expect("serialize"),
        serde_json::json!([{ "a": 1 }, { "#1": 2, "#2": 3 }])
    );
}

#[tokio::test]
#[ignore = "requires local SQL Server (bun run db:up)"]
async fn import_script_round_trips() {
    let _guard = schema_lock().await;
    let session = connect(None).await;
    let scripts: serde_json::Value = serde_json::from_str(include_str!(
        "../../core/tests/fixtures/import_scripts.json"
    ))
    .expect("import_scripts.json");
    let script = |key: &str| {
        scripts["SQLServer"][key]
            .as_str()
            .expect("a script")
            .to_string()
    };
    let drop_table = "DROP TABLE IF EXISTS dbo.import_check";
    let columns = [
        "CONVERT(nvarchar(max), [id])",
        "CONVERT(nvarchar(max), [big])",
        "CONVERT(nvarchar(max), [amount])",
        "CONVERT(nvarchar(max), [ratio])",
        "CONVERT(nvarchar(max), [flag])",
        "CONVERT(nvarchar(max), [at], 121)",
        "CONVERT(nvarchar(max), [name])",
        "CONVERT(nvarchar(max), [code])",
        "CONVERT(nvarchar(max), [doc])",
        "CONVERT(nvarchar(max), [data], 1)",
        "CONVERT(nvarchar(max), [it's \"odd\" name])",
        "CONVERT(nvarchar(max), [made])",
        "CONVERT(nvarchar(max), [empty_day])",
        "CONVERT(nvarchar(max), [born], 121)",
        "CONVERT(nvarchar(max), [price], 2)",
        "CONVERT(nvarchar(max), [most], 2)",
        "CONVERT(nvarchar(max), [guid])",
    ];
    let select = format!(
        "SELECT {} FROM dbo.import_check ORDER BY [id]",
        columns
            .iter()
            .enumerate()
            .map(|(i, column)| format!("N'<' + {column} + N'>' AS c{i}"))
            .collect::<Vec<_>>()
            .join(", ")
    );
    // Under `dmy` SQL Server swaps the day and month of a `datetime` literal that is not ISO 8601.
    for setting in ["", "SET DATEFORMAT dmy;\n"] {
        let mut results = Vec::new();
        for sql in [
            drop_table.to_string(),
            script("create"),
            format!("{setting}{}", script("insert")),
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
                Some(r#"<1>"#),
                Some(r#"<2026-03-04 05:06:07.123>"#),
                Some("<O'Brien\\ said; \\\nGO\nnext \\\r\ncr \\\rtwo \\\\\rrun \\\r\r\nbare\\\r mid \\\r\r\nlast\\\r\n>"),
                Some(r#"<\x41>"#),
                Some(r#"<{"a": "O'Brien\\", "n": 9007199254740993}>"#),
                Some(r#"<0xDEADBEEF>"#),
                Some(r#"<quoted>"#),
                Some(r#"<auto>"#),
                None,
                Some(r#"<2026-03-04 00:00:00.000>"#),
                Some(r#"<-1234.5000>"#),
                Some(r#"<922337203685477.5807>"#),
                None,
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
                None,
                None,
                None,
            ],
        ];
        assert_eq!(rows.len(), expected.len());
        for (row, expected) in rows.iter().zip(expected) {
            for ((column, got), want) in columns.iter().zip(row).zip(expected) {
                assert_eq!(got.as_deref(), *want, "{column} {setting}");
            }
        }
    }
}

#[tokio::test]
#[ignore = "requires local SQL Server (bun run db:up)"]
async fn quoted_literals_keep_every_backslash_and_line_break() {
    let session = connect(None).await;
    let mut values = vec![String::new()];
    let mut longest = values.clone();
    for _ in 0..5 {
        longest = longest
            .iter()
            .flat_map(|value| ["\\", "\r", "\n", "a"].map(|next| format!("{value}{next}")))
            .collect();
        values.extend(longest.clone());
    }
    for batch in values.chunks(200) {
        let columns: Vec<String> = batch
            .iter()
            .enumerate()
            .map(|(i, value)| {
                let literal = TSqlSql.quote_literal(value);
                format!("CONVERT(varchar(max), CONVERT(varbinary(max), {literal}), 2) AS c{i}")
            })
            .collect();
        let results = session
            .execute(&format!("SELECT {}", columns.join(", ")), None)
            .await
            .expect("select");
        assert!(results[0].error.is_none(), "{:?}", results[0].error);
        let row = &results[0].rows.as_ref().expect("rows")[0];
        for (i, value) in batch.iter().enumerate() {
            let utf16: String = value
                .encode_utf16()
                .flat_map(u16::to_le_bytes)
                .map(|byte| format!("{byte:02X}"))
                .collect();
            let stored = &row[format!("c{i}")];
            assert_eq!(stored.to_string().trim_matches('"'), utf16, "{value:?}");
        }
    }
}

#[tokio::test]
#[ignore = "requires local SQL Server (bun run db:up)"]
async fn a_type_change_keeps_the_default_and_a_unique_constraint_can_go() {
    let _guard = schema_lock().await;
    let session = connect(None).await;
    for sql in [
        "DROP TABLE IF EXISTS dbo.alter_probe",
        "CREATE TABLE dbo.alter_probe (status nvarchar(50) NOT NULL CONSTRAINT df_probe DEFAULT (N'new'), code int CONSTRAINT uq_probe UNIQUE)",
        "ALTER TABLE [dbo].[alter_probe] DROP CONSTRAINT [df_probe]",
        "ALTER TABLE [dbo].[alter_probe] ALTER COLUMN [status] nvarchar(80) NOT NULL",
        "ALTER TABLE [dbo].[alter_probe] ADD CONSTRAINT [df_probe] DEFAULT ((N'new')) FOR [status]",
        "ALTER TABLE [dbo].[alter_probe] DROP CONSTRAINT [uq_probe]",
        "INSERT INTO dbo.alter_probe (code) VALUES (1)",
        "INSERT INTO dbo.alter_probe (code) VALUES (1)",
    ] {
        let results = session.execute(sql, None).await.expect("execute");
        assert!(
            results.iter().all(|result| result.error.is_none()),
            "{sql}: {results:?}"
        );
    }
    let found = session
        .execute(
            "SELECT code FROM dbo.alter_probe WHERE status = N'new'",
            None,
        )
        .await
        .expect("select");
    assert_eq!(row_count(&found[0]), 2);
    session
        .execute("DROP TABLE dbo.alter_probe", None)
        .await
        .expect("drop");
}

#[tokio::test]
#[ignore = "requires local SQL Server (bun run db:up)"]
async fn introspection_marks_composite_keys_and_prefers_single_column_ones() {
    let _guard = schema_lock().await;
    let session = connect(None).await;
    let drops = [
        "DROP TABLE IF EXISTS zz_fk_tasks",
        "DROP TABLE IF EXISTS zz_fk_projects",
        "DROP TABLE IF EXISTS zz_fk_users",
        "DROP TABLE IF EXISTS zz_fk_tenants",
    ];
    for sql in drops {
        session.execute(sql, None).await.expect("clean up");
    }
    for sql in [
        "CREATE TABLE zz_fk_tenants (id int NOT NULL PRIMARY KEY)",
        "CREATE TABLE zz_fk_users (tenant_id int NOT NULL, user_id int NOT NULL, PRIMARY KEY (tenant_id, user_id))",
        "CREATE TABLE zz_fk_projects (tenant_id int NOT NULL, project_id int NOT NULL, PRIMARY KEY (tenant_id, project_id))",
        "CREATE TABLE zz_fk_tasks (tenant_id int, user_id int, project_id int,
            CONSTRAINT a_zz_fk_user FOREIGN KEY (tenant_id, user_id) REFERENCES zz_fk_users (tenant_id, user_id),
            CONSTRAINT b_zz_fk_project FOREIGN KEY (tenant_id, project_id) REFERENCES zz_fk_projects (tenant_id, project_id),
            CONSTRAINT z_zz_fk_tenant FOREIGN KEY (tenant_id) REFERENCES zz_fk_tenants (id))",
    ] {
        for result in session.execute(sql, None).await.expect("setup") {
            assert!(result.error.is_none(), "{:?}", result.error);
        }
    }
    let schema = session.introspect().await.expect("introspect");
    for sql in drops {
        session.execute(sql, None).await.expect("clean up");
    }
    let tasks = schema
        .tables
        .iter()
        .find(|table| table.schema == "dbo" && table.name == "zz_fk_tasks")
        .expect("tasks");
    let keys: Vec<_> = tasks
        .columns
        .iter()
        .map(|column| {
            let key = column.foreign_key.as_ref().expect("foreign key");
            (column.name.as_str(), key.name.as_deref(), key.composite)
        })
        .collect();
    assert_eq!(
        keys,
        [
            ("tenant_id", Some("z_zz_fk_tenant"), None),
            ("user_id", Some("a_zz_fk_user"), Some(true)),
            ("project_id", Some("b_zz_fk_project"), Some(true)),
        ]
    );
}

async fn run_all(session: &dyn Session, sql: &str) {
    for result in session.execute(sql, None).await.expect("execute") {
        assert!(result.error.is_none(), "{sql}: {:?}", result.error);
    }
}

/// The text the designer opens for a view or routine, with the routine's catalog entry.
async fn module_text(
    session: &dyn Session,
    schema: &str,
    name: &str,
) -> (String, Option<serde_json::Value>) {
    let database = session.introspect().await.expect("introspect");
    let is_module = |found: (&str, &str)| found == (schema, name);
    if let Some(view) = database
        .tables
        .iter()
        .find(|table| is_module((&table.schema, &table.name)))
    {
        assert_eq!(view.is_view, Some(true), "{name}");
        return (view.view_sql.clone().expect("view text"), None);
    }
    let routine = database
        .routines
        .iter()
        .find(|routine| is_module((&routine.schema, &routine.name)))
        .unwrap_or_else(|| panic!("{schema}.{name}"));
    assert!(!routine.has_sql_body, "{name} must stay editable");
    let source = session
        .routine_source(schema, &routine.oid)
        .await
        .expect("source");
    assert!(
        source.definition.to_lowercase().contains("create"),
        "{}",
        source.definition
    );
    let mut described = serde_json::to_value(routine).expect("serialize");
    described
        .as_object_mut()
        .expect("object")
        .retain(|key, _| ["kind", "parameters", "returnType", "securityDefiner"].contains(&&**key));
    (source.body, Some(described))
}

async fn assert_fails(session: &dyn Session, sql: &str) {
    let results = session.execute(sql, None).await.expect("execute");
    assert!(
        results.iter().any(|result| result.error.is_some()),
        "{sql}: {results:?}"
    );
}

/// Every object with the name, in any schema, with what a drop would lose.
async fn module_states(session: &dyn Session, name: &str) -> Vec<serde_json::Value> {
    let sql = format!(
        "SELECT o.object_id AS id, m.definition, CAST(ep.value AS nvarchar(100)) AS comment,
            (SELECT STRING_AGG(t.name, N',') FROM sys.triggers t WHERE t.parent_id = o.object_id) AS triggers
         FROM sys.objects o
         JOIN sys.sql_modules m ON m.object_id = o.object_id
         LEFT JOIN sys.extended_properties ep ON ep.class = 1 AND ep.major_id = o.object_id AND ep.minor_id = 0
         WHERE o.name = N'{name}' ORDER BY SCHEMA_NAME(o.schema_id)"
    );
    let results = session.execute(&sql, None).await.expect("states");
    assert!(results[0].error.is_none(), "{:?}", results[0].error);
    let rows = serde_json::to_value(&results[0].rows).expect("serialize");
    rows.as_array().expect("rows").clone()
}

#[tokio::test]
#[ignore = "requires local SQL Server (bun run db:up)"]
async fn a_plain_module_can_be_edited_and_moved() {
    let _guard = schema_lock().await;
    let session = connect(None).await;
    let session = session.as_ref();
    let cases: Vec<serde_json::Value> =
        serde_json::from_str(include_str!("fixtures/module_edits.json"))
            .expect("module_edits.json");
    for case in &cases {
        let field = |key: &str| case[key].as_str().expect("a string").to_string();
        let name = field("name");
        let kind = match case["routine"]["kind"].as_str() {
            Some("procedure") => "PROCEDURE",
            Some(_) => "FUNCTION",
            None => "VIEW",
        };
        let clean_up = format!("DROP {kind} IF EXISTS dbo.{name}, sales.{name}, dbo.{name}_new");
        let value = |schema: &'static str, object: String| {
            let call = field("call")
                .replace("{schema}", schema)
                .replace(&name, &object);
            async move {
                let results = session.execute(&call, None).await.expect("call");
                let last = results.last().expect("a result");
                assert!(last.error.is_none(), "{call}: {:?}", last.error);
                last.rows.as_ref().expect("rows")[0]["n"].clone()
            }
        };
        run_all(session, &clean_up).await;

        run_all(session, &field("create")).await;
        let (body, routine) = module_text(session, "dbo", &name).await;
        assert_eq!(body, field("body"));
        assert_eq!(routine.as_ref(), case.get("routine"), "{name}");
        assert_eq!(value("dbo", name.clone()).await, case["before"], "{name}");

        run_all(session, &field("edit")).await;
        let (text, routine) = module_text(session, "dbo", &name).await;
        assert!(!text.contains("CREATE"), "{text}");
        assert_eq!(routine.as_ref(), case.get("routine"), "{name}");
        assert_eq!(value("dbo", name.clone()).await, case["after"], "{name}");

        run_all(
            session,
            &format!("EXEC sys.sp_addextendedproperty N'MS_Description', N'note', N'SCHEMA', N'dbo', N'{kind}', N'{name}'"),
        )
        .await;
        if kind == "VIEW" {
            run_all(
                session,
                &format!("CREATE TRIGGER dbo.{name}_trg ON dbo.{name} INSTEAD OF INSERT AS SELECT 1 AS n"),
            )
            .await;
        }
        let before = module_states(session, &name).await;
        assert_eq!(before.len(), 1, "{before:?}");
        assert_eq!(before[0]["comment"], "note", "{before:?}");

        assert_fails(session, &field("brokenMove")).await;
        assert_eq!(module_states(session, &name).await, before);

        run_all(session, &field("create").replace("dbo", "sales")).await;
        let both = module_states(session, &name).await;
        assert_eq!(both.len(), 2, "{both:?}");
        assert_fails(session, &field("move")).await;
        assert_eq!(module_states(session, &name).await, both);
        run_all(session, &format!("DROP {kind} sales.{name}")).await;

        run_all(session, &field("move")).await;
        let moved = module_states(session, &name).await;
        assert_eq!(moved.len(), 1, "{moved:?}");
        for key in ["id", "comment", "triggers"] {
            assert_eq!(moved[0][key], before[0][key], "{name} {key}");
        }
        let stored = moved[0]["definition"].as_str().expect("definition");
        assert!(stored.contains(&format!("[sales].[{name}]")), "{stored}");
        let (text, routine) = module_text(session, "sales", &name).await;
        assert!(!text.contains("CREATE"), "{text}");
        assert_eq!(routine.as_ref(), case.get("routine"), "{name}");
        assert_eq!(value("sales", name.clone()).await, case["after"], "{name}");

        run_all(session, &field("moveBackRenamed")).await;
        let renamed = format!("{name}_new");
        let back = module_states(session, &renamed).await;
        assert_eq!(back.len(), 1, "{back:?}");
        for key in ["id", "comment", "triggers"] {
            assert_eq!(back[0][key], before[0][key], "{renamed} {key}");
        }
        assert_eq!(value("dbo", renamed).await, case["after"], "{name}");

        run_all(session, &clean_up).await;
    }
}

#[tokio::test]
#[ignore = "requires local SQL Server (bun run db:up)"]
async fn a_module_the_form_cannot_rebuild_keeps_its_full_text() {
    let _guard = schema_lock().await;
    let session = connect(None).await;
    let session = session.as_ref();
    let (totals, _) = module_text(session, "sales", "order_totals").await;
    assert!(totals.contains("WITH SCHEMABINDING"), "{totals}");
    let (ids, _) = module_text(session, "sales", "order_ids").await;
    assert!(ids.contains("RETURNS TABLE"), "{ids}");

    let clean_up =
        "DROP PROCEDURE IF EXISTS dbo.zz_nulls, dbo.zz_quotes, dbo.zz_no_quotes, dbo.zz_default, dbo.zz_numbered";
    run_all(session, clean_up).await;
    for sql in [
        "SET ANSI_NULLS OFF\nGO\nCREATE PROCEDURE dbo.zz_nulls AS SELECT 1 AS n\nGO\nSET ANSI_NULLS ON",
        "SET QUOTED_IDENTIFIER OFF\nGO\nCREATE PROCEDURE dbo.zz_quotes AS SELECT \"text\" AS n\nGO\nCREATE PROCEDURE dbo.zz_no_quotes AS SELECT 1 AS n\nGO\nSET QUOTED_IDENTIFIER ON",
        "CREATE PROCEDURE dbo.zz_numbered AS SELECT 1 AS n\nGO\nCREATE PROCEDURE dbo.zz_numbered;2 AS SELECT 2 AS n",
        "CREATE PROCEDURE dbo.zz_default @a int = 5 AS SELECT @a AS n",
    ] {
        run_all(session, sql).await;
    }
    for name in ["zz_nulls", "zz_quotes", "zz_default", "zz_numbered"] {
        let (text, _) = module_text(session, "dbo", name).await;
        assert!(text.starts_with("CREATE PROCEDURE"), "{name}: {text}");
    }
    let (text, _) = module_text(session, "dbo", "zz_no_quotes").await;
    assert_eq!(text, "SELECT 1 AS n");
    run_all(session, clean_up).await;
}

#[tokio::test]
#[ignore = "requires local SQL Server (bun run db:up)"]
async fn a_change_to_a_view_text_changes_the_fingerprint() {
    let _guard = schema_lock().await;
    let session = connect(None).await;
    let session = session.as_ref();
    let mut fingerprints = Vec::new();
    for minimum in [1, 1, 2] {
        run_all(
            session,
            &format!("CREATE OR ALTER VIEW dbo.zz_print AS SELECT id FROM dbo.users WHERE id > {minimum}"),
        )
        .await;
        fingerprints.push(session.schema_fingerprint().await.expect("fingerprint"));
    }
    run_all(session, "DROP VIEW dbo.zz_print").await;
    assert_eq!(fingerprints[0], fingerprints[1]);
    assert_ne!(fingerprints[1], fingerprints[2]);
}

#[tokio::test]
#[ignore = "requires local SQL Server (bun run db:up)"]
async fn cells_round_trip() {
    let _guard = schema_lock().await;
    let session = connect(None).await;
    if let Err(problems) =
        db_core::conformance::assert_cell_scripts(session.as_ref(), "SQLServer").await
    {
        panic!("{problems}");
    }
}
