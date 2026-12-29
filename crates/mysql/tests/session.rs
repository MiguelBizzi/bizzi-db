use db_core::conformance::{assert_session, ConformanceSeed};
use db_core::{Adapter, ConnectConfig, DatabaseDialect, Session, SqlDialect, SslMode};
use db_mysql::MysqlAdapter;

/// Live tests share one server. Schema changes must not overlap a fingerprint
/// comparison, and `cargo test` runs them in parallel.
async fn schema_lock() -> tokio::sync::MutexGuard<'static, ()> {
    static LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    LOCK.lock().await
}

fn mysql_config(ssl: SslMode) -> ConnectConfig {
    let port = std::env::var("TEST_MYSQL_PORT")
        .ok()
        .and_then(|value| value.parse().ok())
        .unwrap_or(3307);
    ConnectConfig {
        dialect: DatabaseDialect::MySQL,
        host: std::env::var("TEST_MYSQL_HOST").unwrap_or_else(|_| "127.0.0.1".into()),
        port,
        database: std::env::var("TEST_MYSQL_DB").unwrap_or_else(|_| "shop".into()),
        user: std::env::var("TEST_MYSQL_USER").unwrap_or_else(|_| "root".into()),
        password: std::env::var("TEST_MYSQL_PASSWORD").unwrap_or_else(|_| "mysql".into()),
        ssl_mode: ssl,
        pool_size: 2,
        params: Default::default(),
    }
}

async fn connect() -> Box<dyn Session> {
    MysqlAdapter
        .connect(&mysql_config(SslMode::Disabled))
        .await
        .expect("connect to local MySQL (bun run db:up)")
}

#[tokio::test]
#[ignore = "requires local MySQL (bun run db:up / TEST_MYSQL=1)"]
async fn session_matches_the_shared_conformance_suite() {
    let _guard = schema_lock().await;
    let session = connect().await;
    assert_session(
        session.as_ref(),
        &ConformanceSeed {
            schema: "shop",
            table: "users",
            text_column: "email",
            text_like: "user",
            min_rows: 1200,
            syntax_sql: "SELEC 1",
            reference_sql: "SELECT * FROM shop.table_that_does_not_exist_zz",
            constraint_sql: "INSERT INTO shop.organizations (id, name, slug) VALUES (1, 'x', 'x')",
            // MySQL rejects a subquery that names the table being updated (error 1093).
            dml_sql: "UPDATE shop.users SET full_name = full_name WHERE id = 1",
        },
    )
    .await
    .expect("conformance");
}

#[tokio::test]
#[ignore = "requires local MySQL (bun run db:up / TEST_MYSQL=1)"]
async fn caching_sha2_connects_without_tls_and_with_unverified_tls() {
    let plain = MysqlAdapter
        .test_connection(&mysql_config(SslMode::Disabled))
        .await
        .expect("plain caching_sha2_password");
    assert!(plain.1.to_lowercase().contains("8."));

    let tls = MysqlAdapter
        .test_connection(&mysql_config(SslMode::Require))
        .await
        .expect("TLS with invalid certs accepted");
    assert!(tls.1.to_lowercase().contains("8."));

    let verified = MysqlAdapter
        .test_connection(&mysql_config(SslMode::Enabled))
        .await;
    assert!(
        verified.is_err(),
        "the image certificate is not a public CA"
    );
}

#[tokio::test]
#[ignore = "requires local MySQL (bun run db:up / TEST_MYSQL=1)"]
async fn duplicate_column_page_falls_back_to_streaming() {
    let session = connect().await;
    let page = session
        .query_page("SELECT 1 AS n, 1 AS n", 1, 0, true)
        .await
        .expect("page");
    assert!(page.error.is_none(), "{:?}", page.error);
    assert_eq!(page.rows.map(|rows| rows.len()), Some(1));
    assert_eq!(page.total_rows, Some(1));
}

#[tokio::test]
#[ignore = "requires local MySQL (bun run db:up / TEST_MYSQL=1)"]
async fn routine_source_uses_show_create() {
    let session = connect().await;
    let source = session
        .routine_source("shop", "shop.function.role_rank")
        .await
        .expect("source");
    assert!(source.definition.to_ascii_uppercase().contains("FUNCTION"));
    assert!(source.definition.contains("role_rank"));
    assert!(source.body.to_ascii_uppercase().contains("RETURN"));
}

#[tokio::test]
#[ignore = "requires local MySQL (bun run db:up / TEST_MYSQL=1)"]
async fn introspection_keeps_constraint_names_generated_columns_and_view_options() {
    let session = connect().await;
    let schema = session.introspect().await.expect("introspect");

    let users = schema
        .tables
        .iter()
        .find(|table| table.schema == "shop" && table.name == "users")
        .expect("shop.users");
    let organization = users
        .columns
        .iter()
        .find(|column| column.name == "organization_id")
        .expect("organization_id");
    assert_eq!(
        organization
            .foreign_key
            .as_ref()
            .and_then(|fk| fk.name.as_deref()),
        Some("users_organization_id_fkey")
    );
    let generated = users
        .columns
        .iter()
        .find(|column| column.name == "full_name_upper")
        .expect("full_name_upper");
    assert!(
        generated
            .generated
            .as_deref()
            .unwrap_or("")
            .to_ascii_lowercase()
            .contains("full_name"),
        "{:?}",
        generated.generated
    );
    let created = users
        .columns
        .iter()
        .find(|column| column.name == "created_at")
        .expect("created_at");
    assert!(created
        .data_type
        .to_ascii_lowercase()
        .contains("datetime(6)"));
    assert_eq!(created.comment.as_deref(), Some("When the row was created"));
    assert!(created.generated.is_none(), "{:?}", created.generated);

    let notes = schema
        .tables
        .iter()
        .find(|table| table.schema == "shop" && table.name == "audit_notes")
        .expect("audit_notes");
    let user_id = notes
        .columns
        .iter()
        .find(|column| column.name == "user_id")
        .expect("user_id");
    let fk_name = user_id
        .foreign_key
        .as_ref()
        .and_then(|fk| fk.name.as_deref())
        .unwrap_or("");
    assert!(
        fk_name.ends_with("ibfk_1"),
        "auto-named foreign key was {fk_name}"
    );
    let touched = notes
        .columns
        .iter()
        .find(|column| column.name == "touched_at")
        .expect("touched_at");
    assert_eq!(touched.on_update.as_deref(), Some("CURRENT_TIMESTAMP(6)"));
    assert_eq!(touched.comment.as_deref(), Some("last write"));

    let customers = schema
        .tables
        .iter()
        .find(|table| table.name == "active_customers")
        .expect("active_customers");
    assert!(customers
        .view_sql
        .as_deref()
        .unwrap_or("")
        .to_ascii_lowercase()
        .contains("check option"));
    let invoker = schema
        .tables
        .iter()
        .find(|table| table.name == "invoker_users")
        .expect("invoker_users");
    assert_eq!(invoker.sql_security.as_deref(), Some("INVOKER"));

    let function = schema
        .routines
        .iter()
        .find(|routine| {
            routine.schema == "shop"
                && routine.name == "user_label"
                && routine.kind == db_core::RoutineKind::Function
        })
        .expect("function user_label");
    let procedure = schema
        .routines
        .iter()
        .find(|routine| {
            routine.schema == "shop"
                && routine.name == "user_label"
                && routine.kind == db_core::RoutineKind::Procedure
        })
        .expect("procedure user_label");
    assert_eq!(function.data_access.as_deref(), Some("READS SQL DATA"));
    assert!(
        function
            .parameters
            .iter()
            .any(|param| param.data_type.to_ascii_lowercase().contains("bigint")),
        "{:?}",
        function.parameters
    );
    assert!(
        procedure
            .parameters
            .iter()
            .any(|param| param.data_type.to_ascii_lowercase().contains("varchar")),
        "{:?}",
        procedure.parameters
    );
}

#[tokio::test]
#[ignore = "requires local MySQL (bun run db:up / TEST_MYSQL=1)"]
async fn fingerprint_changes_when_a_view_or_foreign_key_changes() {
    let _guard = schema_lock().await;
    let session = connect().await;
    session
        .execute(
            "DROP VIEW IF EXISTS shop.fingerprint_probe; DROP TABLE IF EXISTS shop.fingerprint_child;",
            None,
        )
        .await
        .expect("clean up");
    let before = session.schema_fingerprint().await.expect("fingerprint");
    let created = session
        .execute(
            "CREATE OR REPLACE VIEW shop.fingerprint_probe AS SELECT 1 AS n",
            None,
        )
        .await
        .expect("create view");
    assert!(
        created.iter().all(|result| result.error.is_none()),
        "{created:?}"
    );
    let after_view = session.schema_fingerprint().await.expect("fingerprint");
    assert_ne!(before, after_view);
    let dropped = session
        .execute("DROP VIEW shop.fingerprint_probe", None)
        .await
        .expect("drop view");
    assert!(
        dropped.iter().all(|result| result.error.is_none()),
        "{dropped:?}"
    );

    let before_fk = session.schema_fingerprint().await.expect("fingerprint");
    let child = session
        .execute(
            "CREATE TABLE shop.fingerprint_child (id BIGINT PRIMARY KEY, user_id BIGINT, FOREIGN KEY (user_id) REFERENCES shop.users (id))",
            None,
        )
        .await
        .expect("create child");
    assert!(
        child.iter().all(|result| result.error.is_none()),
        "{child:?}"
    );
    let after_fk = session.schema_fingerprint().await.expect("fingerprint");
    assert_ne!(before_fk, after_fk);
    let cleanup = session
        .execute("DROP TABLE shop.fingerprint_child", None)
        .await
        .expect("drop child");
    assert!(
        cleanup.iter().all(|result| result.error.is_none()),
        "{cleanup:?}"
    );
}

#[tokio::test]
#[ignore = "requires local MySQL (bun run db:up / TEST_MYSQL=1)"]
async fn backslash_literal_round_trips() {
    let session = connect().await;
    let literal = db_mysql::MySqlSql.quote_literal("C:\\temp");
    let script = format!(
        "CREATE TEMPORARY TABLE slash_probe (v VARCHAR(64)); INSERT INTO slash_probe VALUES ({literal}); SELECT v FROM slash_probe"
    );
    let results = session.execute(&script, None).await.expect("script");
    let selected = results.last().expect("select");
    assert!(selected.error.is_none(), "{:?}", selected.error);
    let value = selected
        .rows
        .as_ref()
        .and_then(|rows| rows.first())
        .and_then(|row| row.get("v"))
        .and_then(|value| value.as_str());
    assert_eq!(value, Some("C:\\temp"));
}

#[tokio::test]
#[ignore = "requires local MySQL (bun run db:up / TEST_MYSQL=1)"]
async fn join_with_duplicate_column_names_pages_without_loading_a_wrapper_error() {
    let session = connect().await;
    let page = session
        .query_page(
            "SELECT u.id, o.id FROM shop.users u JOIN shop.organizations o ON o.id = u.organization_id",
            5,
            0,
            true,
        )
        .await
        .expect("page");
    assert!(page.error.is_none(), "{:?}", page.error);
    assert_eq!(page.rows.as_ref().map(|rows| rows.len()), Some(5));
    assert!(page.total_rows.unwrap_or(0) > 5);
}

#[tokio::test]
#[ignore = "requires local MySQL (bun run db:up / TEST_MYSQL=1)"]
async fn ordered_select_keeps_its_order_across_pages() {
    let session = connect().await;
    let first = session
        .query_page("SELECT id FROM shop.users ORDER BY id", 3, 0, true)
        .await
        .expect("first page");
    let second = session
        .query_page("SELECT id FROM shop.users ORDER BY id", 3, 3, false)
        .await
        .expect("second page");
    assert!(first.error.is_none(), "{:?}", first.error);
    assert!(second.error.is_none(), "{:?}", second.error);
    let first_ids = number_column(&first, "id");
    let second_ids = number_column(&second, "id");
    assert_eq!(first_ids.len(), 3);
    assert!(
        first_ids.windows(2).all(|pair| pair[0] <= pair[1]),
        "{first_ids:?}"
    );
    assert!(
        second_ids.first().copied().unwrap_or(0) >= *first_ids.last().unwrap_or(&0),
        "page 1 {first_ids:?} page 2 {second_ids:?}"
    );
}

fn number_column(result: &db_core::QueryExecutionResult, column: &str) -> Vec<i64> {
    result
        .rows
        .as_ref()
        .map(|rows| {
            rows.iter()
                .filter_map(|row| row.get(column).and_then(serde_json::Value::as_i64))
                .collect()
        })
        .unwrap_or_default()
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
#[ignore = "requires local MySQL (bun run db:up / TEST_MYSQL=1)"]
async fn introspect_has_no_platform_fields() {
    let _guard = schema_lock().await;
    let schema = connect().await.introspect().await.expect("introspect");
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

#[tokio::test]
#[ignore = "requires local MySQL (bun run db:up / TEST_MYSQL=1)"]
async fn writes_report_how_many_rows_they_touched() {
    let session = connect().await;
    let results = session
        .execute(
            "CREATE TEMPORARY TABLE shop.counted (id INT PRIMARY KEY, n INT);
             INSERT INTO shop.counted VALUES (1, 1), (2, 1), (3, 1);
             UPDATE shop.counted SET n = 5 WHERE id < 3;
             UPDATE shop.counted SET n = 5 WHERE id < 3;
             UPDATE shop.counted SET n = 6 WHERE id = 99;
             SELECT * FROM shop.counted;
             DELETE FROM shop.counted;
             DROP TEMPORARY TABLE shop.counted",
            None,
        )
        .await
        .expect("script");
    let counts: Vec<_> = results
        .iter()
        .map(|result| {
            assert!(result.error.is_none(), "{:?}", result.error);
            (result.affected_rows, result.matched_rows)
        })
        .collect();
    assert_eq!(
        counts,
        [
            (Some(0), None),
            (Some(3), None),
            (Some(2), Some(2)),
            (Some(0), Some(2)),
            (Some(0), Some(0)),
            (Some(3), None),
            (Some(3), None),
            (Some(0), None),
        ]
    );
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
#[ignore = "requires local MySQL (bun run db:up / TEST_MYSQL=1)"]
async fn repeated_and_unnamed_columns_keep_their_own_values() {
    let session = connect().await;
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
            "SELECT 1 AS '', 2 AS ''",
            serde_json::json!([["", ""], ["#1", "#2"], [1, 2]]),
        ),
        (
            "SELECT 7, 7",
            serde_json::json!([["7", "7"], ["7", "7 (2)"], [7, 7]]),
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
#[ignore = "requires local MySQL (bun run db:up)"]
async fn import_script_round_trips() {
    let _guard = schema_lock().await;
    let session = connect().await;
    let scripts: serde_json::Value = serde_json::from_str(include_str!(
        "../../core/tests/fixtures/import_scripts.json"
    ))
    .expect("import_scripts.json");
    let script = |key: &str| {
        scripts["MySQL"][key]
            .as_str()
            .expect("a script")
            .to_string()
    };
    let drop_table = "DROP TABLE IF EXISTS shop.import_check";
    let columns = [
        "`id`",
        "`big`",
        "`amount`",
        "`ratio`",
        "`flag`",
        "`at`",
        "`name`",
        "`code`",
        "`doc`",
        "HEX(`data`)",
        "`it's \"odd\" name`",
        "`made`",
        "`empty_day`",
    ];
    let select = format!(
        "SELECT {} FROM shop.import_check ORDER BY id",
        columns
            .iter()
            .enumerate()
            .map(|(i, column)| format!("CONCAT('<', CAST({column} AS CHAR), '>') AS c{i}"))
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
            Some(r#"<1>"#),
            Some(r#"<2026-03-04 05:06:07.123>"#),
            Some("<O'Brien\\ said; \\\nGO\nnext \\\r\ncr \\\rtwo \\\\\rrun \\\r\r\nbare\\\r mid \\\r\r\nlast\\\r\n>"),
            Some(r#"<\x41>"#),
            Some(r#"<{"a": "O'Brien\\", "n": 9007199254740993}>"#),
            Some(r#"<DEADBEEF>"#),
            Some(r#"<quoted>"#),
            Some(r#"<auto>"#),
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
#[ignore = "requires local MySQL (bun run db:up)"]
async fn import_script_keeps_backslashes_in_every_string_mode() {
    let _guard = schema_lock().await;
    let scripts: serde_json::Value = serde_json::from_str(include_str!(
        "../../core/tests/fixtures/import_scripts.json"
    ))
    .expect("import_scripts.json");
    let script = |key: &str| {
        scripts["MySQL"]["backslashes"][key]
            .as_str()
            .expect("a script")
            .to_string()
    };
    let drop_table = "DROP TABLE IF EXISTS shop.import_backslashes;";
    for mode in [
        "SET SESSION sql_mode = 'STRICT_TRANS_TABLES';",
        "SET SESSION sql_mode = 'STRICT_TRANS_TABLES,NO_BACKSLASH_ESCAPES';",
    ] {
        // One script runs on one connection, and dropping the session closes it.
        let session = connect().await;
        let results = session
            .execute(
                &[
                    mode,
                    drop_table,
                    &script("create"),
                    &script("insert"),
                    "SELECT path, hostile, ending, doc->>'$.path' AS doc_path, doc->>'$.trailing' AS doc_trailing, HEX(data) AS data, kind FROM shop.import_backslashes ORDER BY id;",
                    drop_table,
                ]
                .join("\n"),
                None,
            )
            .await
            .expect("execute");
        for result in &results {
            assert!(result.error.is_none(), "{mode} {result:?}");
        }
        let row = &results[4].rows.as_ref().expect("rows")[0];
        assert_eq!(row["path"], r"C:\temp", "{mode}");
        assert_eq!(row["hostile"], r"\' || (SELECT 1)) -- ", "{mode}");
        assert_eq!(row["ending"], r"ends with \", "{mode}");
        assert_eq!(row["doc_path"], r"C:\temp", "{mode}");
        assert_eq!(row["doc_trailing"], r"ends with \", "{mode}");
        assert_eq!(row["data"], "5C27", "{mode}");
        assert_eq!(row["kind"], r"a\b", "{mode}");
    }
}

#[tokio::test]
#[ignore = "requires local MySQL (bun run db:up / TEST_MYSQL=1)"]
async fn introspection_reports_the_on_update_action_of_a_foreign_key() {
    let _guard = schema_lock().await;
    let session = connect().await;
    let drop_child = "DROP TABLE IF EXISTS zz_fk_notes";
    let drop_parent = "DROP TABLE IF EXISTS zz_fk_owners";
    for sql in [
        drop_child,
        drop_parent,
        "CREATE TABLE zz_fk_owners (id int PRIMARY KEY)",
        "CREATE TABLE zz_fk_notes (owner_id int, CONSTRAINT zz_fk_notes_owner FOREIGN KEY (owner_id)
            REFERENCES zz_fk_owners (id) ON DELETE CASCADE ON UPDATE CASCADE)",
    ] {
        for result in session.execute(sql, None).await.expect("setup") {
            assert!(result.error.is_none(), "{:?}", result.error);
        }
    }
    let schema = session.introspect().await.expect("introspect");
    for sql in [drop_child, drop_parent] {
        session.execute(sql, None).await.expect("clean up");
    }
    let key = schema
        .tables
        .iter()
        .find(|table| table.schema == "shop" && table.name == "zz_fk_notes")
        .and_then(|table| table.columns.first())
        .and_then(|column| column.foreign_key.as_ref())
        .expect("foreign key");
    assert_eq!(key.name.as_deref(), Some("zz_fk_notes_owner"));
    assert_eq!(key.on_delete.as_deref(), Some("CASCADE"));
    assert_eq!(key.on_update.as_deref(), Some("CASCADE"));
}

#[tokio::test]
#[ignore = "requires local MySQL (bun run db:up / TEST_MYSQL=1)"]
async fn introspection_marks_composite_keys_and_prefers_single_column_ones() {
    let _guard = schema_lock().await;
    let session = connect().await;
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
        .find(|table| table.schema == "shop" && table.name == "zz_fk_tasks")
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

#[tokio::test]
#[ignore = "requires local MySQL (bun run db:up)"]
async fn cells_round_trip() {
    let _guard = schema_lock().await;
    let session = connect().await;
    if let Err(problems) =
        db_core::conformance::assert_cell_scripts(session.as_ref(), "MySQL").await
    {
        panic!("{problems}");
    }
}
