use std::sync::{Mutex, MutexGuard, PoisonError};

use async_trait::async_trait;
use db_core::{
    AdapterError, DatabaseDialect, DatabaseSchema, PlatformGroup, PlatformOverview,
    PlatformSection, QueryExecutionResult, RoutineSource, Session, TableFilter,
};
use serde_json::Value;

use crate::catalog::{self, AccessFacts, ACCESS_FINGERPRINT_SQL, ACCESS_SQL};
use crate::overview::{self, KnownShape};
use crate::reader::CatalogReader;

pub struct SupabaseSession {
    inner: Box<dyn Session>,
    reader: CatalogReader,
    /// Apart from `reader`, whose reads take turns: a slow query here would hold them all back.
    details: CatalogReader,
    /// Apart from `details`, as a search can read a large table until its time limit. Like the others,
    /// it connects on its first read.
    users: CatalogReader,
    shape: KnownShape,
    access: Mutex<AccessState>,
}

#[derive(Default)]
struct AccessState {
    /// Stands in when the hash cannot be read, so the fingerprint does not move.
    last_hash: Option<String>,
    /// The loaded schema has no access facts.
    missing: bool,
    /// Part of the fingerprint, so that raising it reloads a schema without access facts. It never
    /// goes back down, or the reload that fills them in would be followed by another.
    retries: u32,
}

async fn access_facts(reader: &CatalogReader) -> Result<AccessFacts, AdapterError> {
    let value = reader.read(ACCESS_SQL).await?;
    serde_json::from_value(value).map_err(|error| AdapterError::msg(error.to_string()))
}

impl SupabaseSession {
    pub(crate) fn new(
        inner: Box<dyn Session>,
        reader: CatalogReader,
        details: CatalogReader,
        users: CatalogReader,
    ) -> Self {
        Self {
            inner,
            reader,
            details,
            users,
            shape: KnownShape::default(),
            access: Mutex::default(),
        }
    }

    fn reader_for(&self, group: PlatformGroup) -> &CatalogReader {
        match group {
            PlatformGroup::Essentials => &self.reader,
            PlatformGroup::Details => &self.details,
        }
    }

    fn access(&self) -> MutexGuard<'_, AccessState> {
        self.access.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

#[async_trait]
impl Session for SupabaseSession {
    async fn introspect(&self) -> Result<DatabaseSchema, AdapterError> {
        // A failed read leaves row security unknown; the schema still loads.
        let facts = async { Ok(access_facts(&self.reader).await.ok()) };
        let (mut schema, facts) = tokio::try_join!(self.inner.introspect(), facts)?;
        schema.dialect = DatabaseDialect::Supabase;
        catalog::mark_managed(&mut schema);
        self.access().missing = facts.is_none();
        if let Some(facts) = facts {
            catalog::apply_access(&mut schema, facts);
        }
        Ok(schema)
    }

    async fn schema_fingerprint(&self) -> Result<String, AdapterError> {
        let read = async { Ok(self.reader.read(ACCESS_FINGERPRINT_SQL).await) };
        let (inner, read) = tokio::try_join!(self.inner.schema_fingerprint(), read)?;
        let mut state = self.access();
        if let Ok(Value::String(hash)) = read {
            state.last_hash = Some(hash);
            if std::mem::take(&mut state.missing) {
                state.retries += 1;
            }
        }
        Ok(match (state.last_hash.as_deref(), state.retries) {
            (Some(hash), 0) => format!("{inner}:{hash}"),
            (Some(hash), retries) => format!("{inner}:{hash}:{retries}"),
            (None, _) => inner,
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

    async fn platform_overview(
        &self,
        group: PlatformGroup,
    ) -> Result<PlatformOverview, AdapterError> {
        overview::read(self.reader_for(group), &self.shape, group).await
    }

    async fn platform_users(&self, term: &str) -> Result<PlatformSection, AdapterError> {
        overview::find::users(&self.users, &self.shape, term).await
    }
}

#[cfg(test)]
pub(crate) mod fake {
    use std::collections::VecDeque;
    use std::sync::{Arc, Mutex};

    use async_trait::async_trait;
    use db_core::{
        AdapterError, ConnectionStatus, DatabaseDialect, DatabaseSchema, Environment, Paradigm,
        QueryExecutionResult, RoutineSource, Session, TableFilter, TableSchema,
    };
    use db_postgres::ReadFailure;
    use serde_json::Value;
    use tokio::sync::Barrier;

    use crate::reader::Source;

    /// Starts an answer that ends the connection.
    pub(crate) const GONE: &str = "connection closed";

    /// SQL substring to the rows it returns, or the database error it raises.
    pub(crate) type Answers = Vec<(&'static str, Result<Value, String>)>;

    #[derive(Default)]
    pub(crate) struct FakeSession {
        pub(crate) answers: Answers,
        /// Consumed one per query, ahead of `answers`.
        pub(crate) script: Mutex<VecDeque<Result<Value, String>>>,
        pub(crate) tables: Vec<TableSchema>,
        pub(crate) calls: Arc<Mutex<Vec<String>>>,
        /// Holds each schema or catalog read until as many as it counts have started.
        pub(crate) together: Option<Arc<Barrier>>,
    }

    impl FakeSession {
        fn record(&self, call: String) {
            self.calls.lock().unwrap().push(call);
        }

        async fn wait_for_the_others(&self) {
            if let Some(together) = &self.together {
                together.wait().await;
            }
        }

        fn answer(&self, sql: &str) -> Result<Result<Value, String>, AdapterError> {
            let scripted = self.script.lock().unwrap().pop_front();
            scripted
                .or_else(|| {
                    self.answers
                        .iter()
                        .find(|(needle, _)| sql.contains(needle))
                        .map(|(_, answer)| answer.clone())
                })
                .ok_or_else(|| AdapterError::msg(format!("no answer for {sql}")))
        }
    }

    #[async_trait]
    impl Source for FakeSession {
        async fn read(&self, sql: &str, _params: &[&str]) -> Result<Option<String>, ReadFailure> {
            self.record(format!("read {sql}"));
            self.wait_for_the_others().await;
            let answer = self.answer(sql).map_err(ReadFailure::Refused)?;
            let rows = answer.map_err(|message| {
                let gone = message.starts_with(GONE);
                let error = AdapterError::msg(message);
                if gone {
                    ReadFailure::Disconnected(error)
                } else {
                    ReadFailure::Refused(error)
                }
            })?;
            Ok(rows[0]["json"].as_str().map(str::to_string))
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
            matched_rows: None,
            columns: None,
            column_keys: None,
            binary_columns: None,
            rows,
            error_info: None,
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
            self.wait_for_the_others().await;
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
            self.wait_for_the_others().await;
            Ok("abc".into())
        }

        async fn execute(
            &self,
            sql: &str,
            page_size: Option<i64>,
        ) -> Result<Vec<QueryExecutionResult>, AdapterError> {
            self.record(format!("execute {sql} {page_size:?}"));
            Ok(vec![result(sql, self.answer(sql)?)])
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
    use std::sync::{Arc, Mutex};
    use std::time::Duration;

    use db_core::{
        DatabaseDialect, FilterOperator, PlatformGroup, Session, TableFilter, TableSchema,
    };
    use serde_json::json;
    use tokio::net::TcpListener;
    use tokio::sync::Barrier;

    use super::fake::FakeSession;
    use super::SupabaseSession;
    use crate::catalog::tests::table;
    use crate::reader::tests::{reader, silent_reader};
    use crate::reader::CatalogReader;

    fn row(json: serde_json::Value) -> serde_json::Value {
        json!([{ "json": json.to_string() }])
    }

    /// Fails every read.
    fn unread() -> CatalogReader {
        reader(FakeSession::default())
    }

    /// A session whose pool answers no query, so a read that reaches it fails the test.
    fn session(tables: Vec<TableSchema>, reads: FakeSession) -> SupabaseSession {
        let pool = FakeSession {
            tables,
            ..FakeSession::default()
        };
        SupabaseSession::new(Box::new(pool), reader(reads), unread(), unread())
    }

    #[tokio::test]
    async fn introspect_applies_the_access_facts() {
        let facts = json!({
            "tables": [{ "schema": "public", "table": "todos", "rowSecurity": true }],
            "policies": [],
            "views": []
        });
        let session = session(
            vec![table("public", "todos")],
            FakeSession {
                answers: vec![("relrowsecurity", Ok(row(facts)))],
                ..FakeSession::default()
            },
        );
        let schema = session.introspect().await.unwrap();
        assert_eq!(schema.tables[0].row_security, Some(true));
        assert_eq!(schema.tables[0].policies, Some(Vec::new()));
    }

    #[tokio::test]
    async fn a_failed_access_query_leaves_row_security_unknown() {
        let session = session(
            vec![table("auth", "users"), table("public", "todos")],
            FakeSession {
                answers: vec![("relrowsecurity", Err("canceling statement".into()))],
                ..FakeSession::default()
            },
        );
        let schema = session.introspect().await.unwrap();
        assert_eq!(schema.tables[0].managed, Some(true));
        for table in &schema.tables {
            assert_eq!(table.row_security, None, "{}", table.id);
            assert_eq!(table.policies, None, "{}", table.id);
        }
    }

    #[tokio::test]
    async fn the_fingerprint_adds_the_access_hash() {
        let session = session(
            Vec::new(),
            FakeSession {
                answers: vec![("pg_publication_tables", Ok(json!([{ "json": "\"d41d\"" }])))],
                ..FakeSession::default()
            },
        );
        assert_eq!(session.schema_fingerprint().await.unwrap(), "abc:d41d");
    }

    #[tokio::test]
    async fn a_failed_access_hash_keeps_the_inner_fingerprint() {
        let session = session(
            Vec::new(),
            FakeSession {
                answers: vec![("pg_publication_tables", Err("permission denied".into()))],
                ..FakeSession::default()
            },
        );
        assert_eq!(session.schema_fingerprint().await.unwrap(), "abc");
    }

    #[tokio::test]
    async fn a_failed_access_hash_reuses_the_last_one() {
        let session = session(
            Vec::new(),
            FakeSession {
                script: Mutex::new(
                    [
                        Ok(row(json!("one"))),
                        Err("canceling statement".into()),
                        Ok(row(json!("two"))),
                    ]
                    .into(),
                ),
                ..FakeSession::default()
            },
        );
        for expected in ["abc:one", "abc:one", "abc:two"] {
            assert_eq!(session.schema_fingerprint().await.unwrap(), expected);
        }
    }

    #[tokio::test]
    async fn a_failed_access_query_is_retried_by_the_next_check() {
        let facts = json!({ "tables": [], "policies": [], "views": [] });
        let hash = || Ok(row(json!("one")));
        let failed = || Err("canceling statement".to_string());
        let session = session(
            Vec::new(),
            FakeSession {
                script: Mutex::new(
                    [
                        hash(),
                        failed(),
                        // Nothing to gain from a reload while the hash fails too.
                        failed(),
                        hash(),
                        failed(),
                        hash(),
                        Ok(row(facts)),
                        hash(),
                    ]
                    .into(),
                ),
                ..FakeSession::default()
            },
        );
        let first = session.schema_fingerprint().await.unwrap();
        session.introspect().await.unwrap();
        assert_eq!(session.schema_fingerprint().await.unwrap(), first);
        let second = session.schema_fingerprint().await.unwrap();
        assert_ne!(second, first);
        session.introspect().await.unwrap();
        let third = session.schema_fingerprint().await.unwrap();
        assert_ne!(third, second);
        session.introspect().await.unwrap();
        assert_eq!(session.schema_fingerprint().await.unwrap(), third);
    }

    #[tokio::test]
    async fn the_access_reads_do_not_wait_for_the_reads_of_the_pool() {
        let together = Some(Arc::new(Barrier::new(2)));
        let facts = json!({ "tables": [], "policies": [], "views": [] });
        let session = SupabaseSession::new(
            Box::new(FakeSession {
                together: together.clone(),
                ..FakeSession::default()
            }),
            reader(FakeSession {
                script: Mutex::new([Ok(row(json!("one"))), Ok(row(facts))].into()),
                together,
                ..FakeSession::default()
            }),
            unread(),
            unread(),
        );
        let reads = async {
            assert_eq!(session.schema_fingerprint().await.unwrap(), "abc:one");
            session.introspect().await.unwrap();
        };
        tokio::time::timeout(Duration::from_secs(5), reads)
            .await
            .expect("both reads start without waiting for the other");
    }

    #[tokio::test]
    async fn introspect_reports_the_supabase_dialect() {
        let session = session(Vec::new(), FakeSession::default());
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
        let session = SupabaseSession::new(Box::new(fake), unread(), unread(), unread());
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
        assert_eq!(
            *calls,
            [
                "schema_fingerprint",
                "execute SELECT 1 Some(50)",
                "query_page SELECT 2 10 20 true",
                "preview public.todos 5 15 1",
                "routine_source public 42",
            ]
        );
    }

    #[tokio::test]
    async fn details_that_wait_for_an_answer_leave_the_essentials_to_arrive() {
        let silent = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let section = json!({ "metrics": [], "items": [] });
        let essentials = json!({
            "project": section, "auth": section, "storage": section, "realtime": section,
            "security": section, "extensions": section
        });
        let shape = json!({ "relations": [], "statementsLoaded": false });
        let session = SupabaseSession::new(
            Box::new(FakeSession::default()),
            reader(FakeSession {
                answers: vec![
                    (
                        "auth.users",
                        Ok(row(json!({ "sections": essentials, "shape": shape }))),
                    ),
                    ("'relations'", Ok(row(shape))),
                ],
                ..FakeSession::default()
            }),
            silent_reader(silent.local_addr().unwrap().port()),
            unread(),
        );
        let overview = tokio::select! {
            biased;
            _ = session.reader_for(PlatformGroup::Details).read("SELECT 1") => panic!("the details answered first"),
            overview = session.platform_overview(PlatformGroup::Essentials) => overview.unwrap(),
        };
        assert_eq!(overview.sections.len(), 6);
        assert!(overview
            .sections
            .iter()
            .all(|section| section.error.is_none()));
    }

    #[tokio::test]
    async fn a_user_search_does_not_wait_for_the_details() {
        let silent = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let shape = json!({ "relations": [], "statementsLoaded": false });
        let found = json!({
            "metrics": [], "items": [{ "kind": "user", "name": "ana", "details": {} }]
        });
        let session = SupabaseSession::new(
            Box::new(FakeSession::default()),
            unread(),
            silent_reader(silent.local_addr().unwrap().port()),
            reader(FakeSession {
                script: Mutex::new([Ok(row(shape)), Ok(row(found))].into()),
                ..FakeSession::default()
            }),
        );
        let found = tokio::select! {
            biased;
            _ = session.reader_for(PlatformGroup::Details).read("SELECT 1") => panic!("the details answered first"),
            found = session.platform_users("ana") => found.unwrap(),
        };
        assert_eq!(found.items.len(), 1);
    }

    #[tokio::test]
    async fn the_two_groups_share_what_they_know_about_the_project() {
        let shape = json!({ "relations": [], "statementsLoaded": false });
        let refused = || Err("canceling statement".to_string());
        let reads = FakeSession {
            script: Mutex::new([Ok(row(shape)), refused()].into()),
            ..FakeSession::default()
        };
        let details = FakeSession {
            script: Mutex::new([refused()].into()),
            ..FakeSession::default()
        };
        let calls = details.calls.clone();
        let session = SupabaseSession::new(
            Box::new(FakeSession::default()),
            reader(reads),
            reader(details),
            unread(),
        );
        for group in [PlatformGroup::Essentials, PlatformGroup::Details] {
            session.platform_overview(group).await.unwrap();
        }
        assert!(calls.lock().unwrap()[0].contains("'performance'"));
    }
}
