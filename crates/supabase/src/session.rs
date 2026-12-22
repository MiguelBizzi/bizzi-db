use async_trait::async_trait;
use db_core::{
    AdapterError, DatabaseDialect, DatabaseSchema, QueryExecutionResult, RoutineSource, Session,
    TableFilter,
};

pub struct SupabaseSession {
    inner: Box<dyn Session>,
}

impl SupabaseSession {
    pub(crate) fn new(inner: Box<dyn Session>) -> Self {
        Self { inner }
    }
}

#[async_trait]
impl Session for SupabaseSession {
    async fn introspect(&self) -> Result<DatabaseSchema, AdapterError> {
        let mut schema = self.inner.introspect().await?;
        schema.dialect = DatabaseDialect::Supabase;
        Ok(schema)
    }

    async fn schema_fingerprint(&self) -> Result<String, AdapterError> {
        self.inner.schema_fingerprint().await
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
}

#[cfg(test)]
pub(crate) mod fake {
    use std::sync::{Arc, Mutex};

    use async_trait::async_trait;
    use db_core::{
        AdapterError, ConnectionStatus, DatabaseDialect, DatabaseSchema, Environment, Paradigm,
        QueryExecutionResult, RoutineSource, Session, TableFilter,
    };
    use serde_json::Value;

    /// SQL substring to the rows it returns, or the database error it raises.
    pub(crate) type Answers = Vec<(&'static str, Result<Value, String>)>;

    #[derive(Default)]
    pub(crate) struct FakeSession {
        pub(crate) answers: Answers,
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
            error,
            error_info: None,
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
                tables: Vec::new(),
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
    use db_core::{DatabaseDialect, FilterOperator, Session, TableFilter};
    use serde_json::json;

    use super::fake::FakeSession;
    use super::SupabaseSession;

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

        assert_eq!(
            *calls.lock().unwrap(),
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
