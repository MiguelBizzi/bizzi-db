use std::sync::{Mutex, PoisonError};

use async_trait::async_trait;
use db_core::{
    AdapterError, DatabaseDialect, DatabaseSchema, PlatformOverview, QueryExecutionResult,
    RoutineSource, Session, TableFilter,
};
use serde_json::Value;

use crate::catalog::{self, AccessFacts, ACCESS_FINGERPRINT_SQL, ACCESS_SQL};
use crate::overview;

pub struct SupabaseSession {
    inner: Box<dyn Session>,
    /// Stands in when the access query fails, so the fingerprint does not move.
    last_access: Mutex<Option<String>>,
}

/// `sql` returns one row with one `text` column of JSON.
pub(crate) async fn query_json(session: &dyn Session, sql: &str) -> Result<Value, AdapterError> {
    let script = format!("BEGIN READ ONLY; SET LOCAL statement_timeout = '5s'; {sql}; COMMIT;");
    let results = session.execute(&script, None).await?;
    if let Some(failed) = results.iter().find(|result| result.error.is_some()) {
        // The driver prepares each statement first, so an unknown or forbidden name aborts the
        // transaction before the run that would report it. Outside one, `sql` fails the same way
        // and says why.
        let aborted = failed
            .error_info
            .as_ref()
            .is_some_and(|info| info.code.as_deref() == Some("25P02"));
        let alone = if aborted {
            session.execute(sql, None).await?
        } else {
            Vec::new()
        };
        let error = alone.into_iter().find_map(|result| result.error);
        return Err(AdapterError::msg(
            error.or_else(|| failed.error.clone()).unwrap_or_default(),
        ));
    }
    let cell = results
        .iter()
        .filter_map(|result| result.rows.as_ref()?.first()?.as_object()?.values().next())
        .next()
        .and_then(Value::as_str)
        .ok_or_else(|| AdapterError::msg("empty result"))?;
    serde_json::from_str(cell).map_err(|error| AdapterError::msg(error.to_string()))
}

async fn access_facts(session: &dyn Session) -> Result<AccessFacts, AdapterError> {
    let value = query_json(session, ACCESS_SQL).await?;
    serde_json::from_value(value).map_err(|error| AdapterError::msg(error.to_string()))
}

impl SupabaseSession {
    pub(crate) fn new(inner: Box<dyn Session>) -> Self {
        Self {
            inner,
            last_access: Mutex::default(),
        }
    }
}

#[async_trait]
impl Session for SupabaseSession {
    async fn introspect(&self) -> Result<DatabaseSchema, AdapterError> {
        let mut schema = self.inner.introspect().await?;
        schema.dialect = DatabaseDialect::Supabase;
        catalog::mark_managed(&mut schema);
        // A failed read leaves row security unknown; the schema still loads.
        if let Ok(facts) = access_facts(self.inner.as_ref()).await {
            catalog::apply_access(&mut schema, facts);
        }
        Ok(schema)
    }

    async fn schema_fingerprint(&self) -> Result<String, AdapterError> {
        let inner = self.inner.schema_fingerprint().await?;
        let read = query_json(self.inner.as_ref(), ACCESS_FINGERPRINT_SQL).await;
        let mut last = self
            .last_access
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        if let Ok(Value::String(access)) = read {
            *last = Some(access);
        }
        Ok(match last.as_deref() {
            Some(access) => format!("{inner}:{access}"),
            None => inner,
        })
    }

    async fn execute(
        &self,
        sql: &str,
        page_size: Option<i64>,
    ) -> Result<Vec<QueryExecutionResult>, AdapterError> {
        self.inner.execute(sql, page_size).await
    }

    async fn query_page(
        &self,
        sql: &str,
        limit: i64,
        offset: i64,
        with_count: bool,
    ) -> Result<QueryExecutionResult, AdapterError> {
        self.inner.query_page(sql, limit, offset, with_count).await
    }

    async fn preview(
        &self,
        schema: &str,
        table: &str,
        limit: i64,
        offset: i64,
        filters: &[TableFilter],
    ) -> Result<QueryExecutionResult, AdapterError> {
        self.inner
            .preview(schema, table, limit, offset, filters)
            .await
    }

    async fn routine_source(&self, schema: &str, oid: &str) -> Result<RoutineSource, AdapterError> {
        self.inner.routine_source(schema, oid).await
    }

    async fn platform_overview(&self) -> Result<PlatformOverview, AdapterError> {
        Ok(overview::read(self.inner.as_ref()).await)
    }
}

#[cfg(test)]
pub(crate) mod fake {
    use std::collections::VecDeque;
    use std::sync::{Arc, Mutex};

    use async_trait::async_trait;
    use db_core::{
        AdapterError, ConnectionStatus, DatabaseDialect, DatabaseSchema, Environment, Paradigm,
        QueryError, QueryErrorCategory, QueryExecutionResult, RoutineSource, Session, TableFilter,
        TableSchema,
    };
    use serde_json::Value;

    /// SQL substring to the rows it returns, or the database error it raises.
    pub(crate) type Answers = Vec<(&'static str, Result<Value, String>)>;

    #[derive(Default)]
    pub(crate) struct FakeSession {
        pub(crate) answers: Answers,
        /// Consumed one per `execute`, ahead of `answers`.
        pub(crate) script: Mutex<VecDeque<Result<Value, String>>>,
        pub(crate) tables: Vec<TableSchema>,
        pub(crate) calls: Arc<Mutex<Vec<String>>>,
    }

    impl FakeSession {
        fn record(&self, call: String) {
            self.calls.lock().unwrap().push(call);
        }
    }

    fn result(sql: &str, answer: Result<Value, String>) -> QueryExecutionResult {
        let (rows, error) = match answer {
            Ok(rows) => (
                Some(rows.as_array().expect("fake rows must be an array").clone()),
                None,
            ),
            Err(error) => (None, Some(error)),
        };
        QueryExecutionResult {
            id: "res_fake".into(),
            query: sql.into(),
            timestamp: String::new(),
            execution_time_ms: 0,
            affected_rows: None,
            columns: None,
            rows,
            error_info: error
                .as_deref()
                .filter(|message| message.starts_with("current transaction is aborted"))
                .map(|message| QueryError {
                    code: Some("25P02".into()),
                    ..QueryError::new(QueryErrorCategory::Other, message)
                }),
            error,
            page_size: None,
            page_offset: None,
            total_rows: None,
        }
    }

    #[async_trait]
    impl Session for FakeSession {
        async fn introspect(&self) -> Result<DatabaseSchema, AdapterError> {
            self.record("introspect".into());
            Ok(DatabaseSchema {
                id: String::new(),
                name: "postgres".into(),
                dialect: DatabaseDialect::PostgreSQL,
                version: "17".into(),
                connection_host: String::new(),
                connection_port: 5432,
                environment: Environment::Development,
                status: ConnectionStatus::Connected,
                tables: self.tables.clone(),
                routines: Vec::new(),
                languages: Vec::new(),
                server_version_num: None,
                total_size_mb: 0.0,
                active_connections: 0,
                queries_per_second: 0.0,
                paradigm: Paradigm::Relational,
                collections: Vec::new(),
            })
        }

        async fn schema_fingerprint(&self) -> Result<String, AdapterError> {
            self.record("schema_fingerprint".into());
            Ok("abc".into())
        }

        async fn execute(
            &self,
            sql: &str,
            page_size: Option<i64>,
        ) -> Result<Vec<QueryExecutionResult>, AdapterError> {
            self.record(format!("execute {sql} {page_size:?}"));
            if let Some(answer) = self.script.lock().unwrap().pop_front() {
                return Ok(vec![result(sql, answer)]);
            }
            self.answers
                .iter()
                .find(|(needle, _)| sql.contains(needle))
                .map(|(_, answer)| vec![result(sql, answer.clone())])
                .ok_or_else(|| AdapterError::msg(format!("no answer for {sql}")))
        }

        async fn query_page(
            &self,
            sql: &str,
            limit: i64,
            offset: i64,
            with_count: bool,
        ) -> Result<QueryExecutionResult, AdapterError> {
            self.record(format!("query_page {sql} {limit} {offset} {with_count}"));
            Ok(result(sql, Ok(Value::Array(Vec::new()))))
        }

        async fn preview(
            &self,
            schema: &str,
            table: &str,
            limit: i64,
            offset: i64,
            filters: &[TableFilter],
        ) -> Result<QueryExecutionResult, AdapterError> {
            let filtered = filters.len();
            self.record(format!(
                "preview {schema}.{table} {limit} {offset} {filtered}"
            ));
            Ok(result(table, Ok(Value::Array(Vec::new()))))
        }

        async fn routine_source(
            &self,
            schema: &str,
            oid: &str,
        ) -> Result<RoutineSource, AdapterError> {
            self.record(format!("routine_source {schema} {oid}"));
            Ok(RoutineSource {
                definition: "definition".into(),
                body: "body".into(),
            })
        }
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use db_core::{
        Adapter, ConnectConfig, DatabaseDialect, FilterOperator, Session, SslMode, TableFilter,
    };
    use serde_json::json;

    use super::fake::FakeSession;
    use super::{query_json, SupabaseSession};
    use crate::catalog::tests::table;
    use crate::SupabaseAdapter;

    fn row(json: serde_json::Value) -> serde_json::Value {
        json!([{ "json": json.to_string() }])
    }

    #[tokio::test]
    async fn query_json_runs_read_only_with_a_time_limit() {
        let fake = FakeSession {
            answers: vec![("SELECT facts", Ok(row(json!({ "a": 1 }))))],
            ..FakeSession::default()
        };
        let calls = fake.calls.clone();
        let value = query_json(&fake, "SELECT facts").await.unwrap();
        assert_eq!(value, json!({ "a": 1 }));
        assert_eq!(
            *calls.lock().unwrap(),
            ["execute BEGIN READ ONLY; SET LOCAL statement_timeout = '5s'; SELECT facts; COMMIT; None"]
        );
    }

    #[tokio::test]
    async fn query_json_fails_on_a_result_error() {
        let fake = FakeSession {
            answers: vec![("SELECT facts", Err("permission denied".into()))],
            ..FakeSession::default()
        };
        let error = query_json(&fake, "SELECT facts").await.unwrap_err();
        assert_eq!(error.to_string(), "permission denied");
    }

    #[tokio::test]
    async fn query_json_reports_the_error_behind_an_aborted_transaction() {
        let fake = FakeSession {
            answers: vec![
                ("BEGIN", Err("current transaction is aborted".into())),
                (
                    "SELECT facts",
                    Err("permission denied for schema auth".into()),
                ),
            ],
            ..FakeSession::default()
        };
        let calls = fake.calls.clone();
        let error = query_json(&fake, "SELECT facts").await.unwrap_err();
        assert_eq!(error.to_string(), "permission denied for schema auth");
        assert_eq!(calls.lock().unwrap()[1], "execute SELECT facts None");
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn query_json_names_the_schema_a_role_cannot_read() {
        let var = |name: &str, default: &str| {
            std::env::var(format!("TEST_SUPABASE_{name}")).unwrap_or_else(|_| default.into())
        };
        let session = SupabaseAdapter
            .connect(&ConnectConfig {
                dialect: DatabaseDialect::Supabase,
                host: var("HOST", "127.0.0.1"),
                port: var("PORT", "5434").parse().expect("TEST_SUPABASE_PORT"),
                database: var("DB", "postgres"),
                user: "limited".into(),
                password: "limited".into(),
                ssl_mode: SslMode::Disabled,
                pool_size: 1,
                params: Default::default(),
            })
            .await
            .expect("connect to the Supabase seed");
        let sql = "SELECT to_json(count(*))::text FROM auth.users";
        let error = query_json(session.as_ref(), sql).await.unwrap_err();
        assert_eq!(error.to_string(), "permission denied for schema auth");
    }

    #[tokio::test]
    async fn introspect_applies_the_access_facts() {
        let facts = json!({
            "tables": [{ "schema": "public", "table": "todos", "rowSecurity": true }],
            "policies": []
        });
        let session = SupabaseSession::new(Box::new(FakeSession {
            answers: vec![("relrowsecurity", Ok(row(facts)))],
            tables: vec![table("public", "todos")],
            ..FakeSession::default()
        }));
        let schema = session.introspect().await.unwrap();
        assert_eq!(schema.tables[0].row_security, Some(true));
        assert_eq!(schema.tables[0].policies, Some(Vec::new()));
    }

    #[tokio::test]
    async fn a_failed_access_query_leaves_row_security_unknown() {
        let session = SupabaseSession::new(Box::new(FakeSession {
            answers: vec![("relrowsecurity", Err("canceling statement".into()))],
            tables: vec![table("auth", "users"), table("public", "todos")],
            ..FakeSession::default()
        }));
        let schema = session.introspect().await.unwrap();
        assert_eq!(schema.tables[0].managed, Some(true));
        for table in &schema.tables {
            assert_eq!(table.row_security, None, "{}", table.id);
            assert_eq!(table.policies, None, "{}", table.id);
        }
    }

    #[tokio::test]
    async fn the_fingerprint_adds_the_access_hash() {
        let session = SupabaseSession::new(Box::new(FakeSession {
            answers: vec![("pg_publication_tables", Ok(json!([{ "json": "\"d41d\"" }])))],
            ..FakeSession::default()
        }));
        assert_eq!(session.schema_fingerprint().await.unwrap(), "abc:d41d");
    }

    #[tokio::test]
    async fn a_failed_access_hash_keeps_the_inner_fingerprint() {
        let session = SupabaseSession::new(Box::new(FakeSession {
            answers: vec![("pg_publication_tables", Err("permission denied".into()))],
            ..FakeSession::default()
        }));
        assert_eq!(session.schema_fingerprint().await.unwrap(), "abc");
    }

    #[tokio::test]
    async fn a_failed_access_hash_reuses_the_last_one() {
        let session = SupabaseSession::new(Box::new(FakeSession {
            script: Mutex::new(
                [
                    Ok(row(json!("one"))),
                    Err("canceling statement".into()),
                    Ok(row(json!("two"))),
                ]
                .into(),
            ),
            ..FakeSession::default()
        }));
        for expected in ["abc:one", "abc:one", "abc:two"] {
            assert_eq!(session.schema_fingerprint().await.unwrap(), expected);
        }
    }

    #[tokio::test]
    async fn introspect_reports_the_supabase_dialect() {
        let session = SupabaseSession::new(Box::new(FakeSession::default()));
        let schema = session.introspect().await.unwrap();
        assert_eq!(schema.dialect, DatabaseDialect::Supabase);
    }

    #[tokio::test]
    async fn every_other_call_reaches_the_wrapped_session() {
        let fake = FakeSession {
            answers: vec![("SELECT 1", Ok(json!([{ "one": 1 }])))],
            ..FakeSession::default()
        };
        let calls = fake.calls.clone();
        let session = SupabaseSession::new(Box::new(fake));
        let filters = [TableFilter {
            column: "id".into(),
            operator: FilterOperator::Eq,
            value: "1".into(),
        }];

        assert_eq!(session.schema_fingerprint().await.unwrap(), "abc");
        let results = session.execute("SELECT 1", Some(50)).await.unwrap();
        assert_eq!(results[0].rows, Some(vec![json!({ "one": 1 })]));
        session.query_page("SELECT 2", 10, 20, true).await.unwrap();
        session
            .preview("public", "todos", 5, 15, &filters)
            .await
            .unwrap();
        let source = session.routine_source("public", "42").await.unwrap();
        assert_eq!(source.body, "body");

        let calls = calls.lock().unwrap();
        assert!(calls[1].contains("pg_publication_tables"), "{}", calls[1]);
        assert_eq!(
            [&calls[..1], &calls[2..]].concat(),
            [
                "schema_fingerprint",
                "execute SELECT 1 Some(50)",
                "query_page SELECT 2 10 20 true",
                "preview public.todos 5 15 1",
                "routine_source public 42",
            ]
        );
    }
}
