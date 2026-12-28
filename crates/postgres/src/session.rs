use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use async_trait::async_trait;
use chrono::Utc;
use db_core::{
    clamp_pool_size, clamp_preview_page, count_select_sql, paged_select_sql, split_sql_statements,
    Adapter, AdapterError, ConnectConfig, ConnectionStatus, DatabaseDialect, DatabaseSchema,
    QueryError, QueryErrorCategory, QueryExecutionResult, RoutineSource, Session, TableFilter,
};
use deadpool_postgres::{ManagerConfig, Pool, PoolError, RecyclingMethod, Runtime};
use tokio_postgres::error::SqlState;
use tokio_postgres::types::{FromSql, ToSql, Type};
use tokio_postgres::{
    config::SslMode, error::Severity, Error as PgError, NoTls, Row, SimpleQueryMessage,
};
use uuid::Uuid;

use crate::connect_error::connect_failure;
use crate::error::query_error_from;
use crate::filter::where_clause;
use crate::ident::qualify_table;
use crate::objects::{
    index_from_row, index_query, routine_from_row, routine_query, LANGUAGE_QUERY,
    ROUTINE_SOURCE_QUERY,
};
use crate::tls::tls_connector;
use crate::values::{collect_simple, first_count};
use crate::verified::VerifiedTls;

pub struct PostgresAdapter;

pub struct PostgresSession {
    pool: Pool,
    /// Set by the first connection. Failures after it keep the pool's own wording.
    connected: AtomicBool,
}

impl PostgresAdapter {
    /// Opens no connection until the session is first used.
    pub fn session_with_roots(
        &self,
        cfg: &ConnectConfig,
        extra_roots_pem: &[&[u8]],
    ) -> Result<PostgresSession, AdapterError> {
        Ok(PostgresSession {
            pool: create_pool(cfg, extra_roots_pem)?,
            connected: AtomicBool::new(false),
        })
    }

    pub async fn connect_with_roots(
        &self,
        cfg: &ConnectConfig,
        extra_roots_pem: &[&[u8]],
    ) -> Result<Box<dyn Session>, AdapterError> {
        Ok(Box::new(self.session_with_roots(cfg, extra_roots_pem)?))
    }

    pub async fn test_connection_with_roots(
        &self,
        cfg: &ConnectConfig,
        extra_roots_pem: &[&[u8]],
    ) -> Result<(u64, String), AdapterError> {
        let started = Instant::now();
        let session = self.connect_with_roots(cfg, extra_roots_pem).await?;
        let result = session.execute("SELECT version()", None).await?;
        let first = result
            .into_iter()
            .next()
            .unwrap_or_else(|| QueryExecutionResult {
                id: format!("res_{}", Uuid::new_v4()),
                query: "SELECT version()".into(),
                timestamp: Utc::now().to_rfc3339(),
                execution_time_ms: 0,
                affected_rows: None,
                matched_rows: None,
                columns: None,
                column_keys: None,
                rows: None,
                error: Some("empty result".into()),
                error_info: None,
                page_size: None,
                page_offset: None,
                total_rows: None,
            });
        let latency = started.elapsed().as_millis() as u64;
        if let Some(err) = first.error {
            return Err(AdapterError::msg(err));
        }
        let version = first
            .rows
            .as_ref()
            .and_then(|rows| rows.first())
            .and_then(|row| row.as_object())
            .and_then(|obj| obj.values().next())
            .map(|v| v.as_str().unwrap_or("PostgreSQL").to_string())
            .unwrap_or_else(|| "PostgreSQL".to_string());
        Ok((latency, version))
    }
}

#[async_trait]
impl Adapter for PostgresAdapter {
    async fn test_connection(&self, cfg: &ConnectConfig) -> Result<(u64, String), AdapterError> {
        self.test_connection_with_roots(cfg, &[]).await
    }

    async fn connect(&self, cfg: &ConnectConfig) -> Result<Box<dyn Session>, AdapterError> {
        self.connect_with_roots(cfg, &[]).await
    }
}

#[async_trait]
impl Session for PostgresSession {
    async fn introspect(&self) -> Result<DatabaseSchema, AdapterError> {
        introspect(self).await
    }

    async fn schema_fingerprint(&self) -> Result<String, AdapterError> {
        schema_fingerprint(self).await
    }

    async fn execute(
        &self,
        sql: &str,
        page_size: Option<i64>,
    ) -> Result<Vec<QueryExecutionResult>, AdapterError> {
        run_script(self, sql, page_size).await
    }

    async fn query_page(
        &self,
        sql: &str,
        limit: i64,
        offset: i64,
        with_count: bool,
    ) -> Result<QueryExecutionResult, AdapterError> {
        let client = self.client().await?;
        let page = PageRequest {
            limit,
            offset,
            with_count,
        };
        Ok(run_statement(&client, sql.trim().trim_end_matches(';'), Some(page)).await)
    }

    async fn preview(
        &self,
        schema: &str,
        table: &str,
        limit: i64,
        offset: i64,
        filters: &[TableFilter],
    ) -> Result<QueryExecutionResult, AdapterError> {
        let (limit, offset) = clamp_preview_page(limit, offset);
        let table = qualify_table(schema, table);
        let filter = where_clause(filters);
        let sql = format!("SELECT * FROM {table}{filter} LIMIT {limit} OFFSET {offset}");
        let client = self.client().await?;
        let mut result = run_statement(&client, &sql, None).await;
        if !filter.is_empty() && result.error.is_none() {
            let count_sql = format!("SELECT COUNT(*) FROM {table}{filter}");
            if let Ok(messages) = client.simple_query(&count_sql).await {
                result.total_rows = first_count(&messages);
            }
        }
        Ok(result)
    }

    async fn routine_source(&self, schema: &str, oid: &str) -> Result<RoutineSource, AdapterError> {
        let client = self.client().await?;
        let rows = client
            .query(ROUTINE_SOURCE_QUERY, &[&oid, &schema])
            .await
            .map_err(|e| AdapterError::msg(e.to_string()))?;
        let row = rows.first().ok_or_else(|| {
            AdapterError::msg("This routine no longer exists. Refresh the schema.")
        })?;
        Ok(RoutineSource {
            definition: row.get(0),
            body: row.get(1),
        })
    }
}

fn pg_config(cfg: &ConnectConfig) -> tokio_postgres::Config {
    let mut tokio_cfg = tokio_postgres::Config::new();
    tokio_cfg.host(&cfg.host);
    tokio_cfg.port(cfg.port);
    tokio_cfg.user(&cfg.user);
    tokio_cfg.password(&cfg.password);
    tokio_cfg.dbname(&cfg.database);
    tokio_cfg.ssl_mode(tokio_ssl_mode(cfg.ssl_mode));
    tokio_cfg
}

fn tokio_ssl_mode(mode: db_core::SslMode) -> SslMode {
    if mode.uses_tls() {
        SslMode::Require
    } else {
        SslMode::Disable
    }
}

fn create_pool(cfg: &ConnectConfig, extra_roots_pem: &[&[u8]]) -> Result<Pool, AdapterError> {
    let manager_cfg = ManagerConfig {
        recycling_method: RecyclingMethod::Fast,
    };
    let size = clamp_pool_size(cfg.pool_size) as usize;
    let manager = if cfg.ssl_mode == db_core::SslMode::Enabled && !extra_roots_pem.is_empty() {
        let tls = VerifiedTls::new(extra_roots_pem)?;
        deadpool_postgres::Manager::from_config(pg_config(cfg), tls, manager_cfg)
    } else if cfg.ssl_mode.uses_tls() {
        let tls = tls_connector(cfg.ssl_mode, extra_roots_pem)?;
        deadpool_postgres::Manager::from_config(pg_config(cfg), tls, manager_cfg)
    } else {
        deadpool_postgres::Manager::from_config(pg_config(cfg), NoTls, manager_cfg)
    };
    Pool::builder(manager)
        .max_size(size)
        .runtime(Runtime::Tokio1)
        .build()
        .map_err(|e| AdapterError::msg(e.to_string()))
}

/// Why `read_only` has no answer.
#[derive(Debug)]
pub enum ReadFailure {
    /// No connection could be opened, or it ended before the answer.
    Disconnected(AdapterError),
    /// The server refused the query, and the connection goes on.
    Refused(AdapterError),
}

impl ReadFailure {
    fn of(error: &tokio_postgres::Error, sql: &str) -> Self {
        let message = AdapterError::msg(query_error_from(error, sql).message);
        let goes_on = error.as_db_error().is_some_and(|db| {
            !matches!(
                db.parsed_severity(),
                Some(Severity::Fatal | Severity::Panic)
            )
        });
        if goes_on {
            Self::Refused(message)
        } else {
            Self::Disconnected(message)
        }
    }
}

impl std::fmt::Display for ReadFailure {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Disconnected(error) | Self::Refused(error) => error.fmt(f),
        }
    }
}

impl From<ReadFailure> for AdapterError {
    fn from(failure: ReadFailure) -> Self {
        match failure {
            ReadFailure::Disconnected(error) | ReadFailure::Refused(error) => error,
        }
    }
}

async fn first_cell(
    client: &tokio_postgres::Client,
    sql: &str,
    params: &[&str],
) -> Result<Option<String>, tokio_postgres::Error> {
    if params.is_empty() {
        let answer = client.simple_query(sql).await?;
        return Ok(answer.iter().find_map(|message| match message {
            SimpleQueryMessage::Row(row) => row.get(0).map(str::to_string),
            _ => None,
        }));
    }
    let params: Vec<(&(dyn ToSql + Sync), Type)> = params
        .iter()
        .map(|param| (param as &(dyn ToSql + Sync), Type::TEXT))
        .collect();
    match client.query_typed(sql, &params).await?.first() {
        Some(row) => row.try_get(0),
        None => Ok(None),
    }
}

impl PostgresSession {
    /// Runs one query in a read-only transaction of its own, in a single round trip, and returns
    /// the first column of its first row. `sql` is built by the app and holds no other statement.
    /// `params` are bound as text, so they are no part of it.
    pub async fn read_only(
        &self,
        sql: &str,
        params: &[&str],
        statement_timeout: Duration,
        lock_timeout: Duration,
    ) -> Result<Option<String>, ReadFailure> {
        let client = self.client().await.map_err(ReadFailure::Disconnected)?;
        let begin = format!(
            "BEGIN READ ONLY; SET LOCAL statement_timeout = {}; SET LOCAL lock_timeout = {}",
            statement_timeout.as_millis(),
            lock_timeout.as_millis()
        );
        // Three messages: a failed query skips the rest of its own, and the COMMIT must still run to
        // roll back. Before PostgreSQL 13 one timer covered a whole message, so limits set beside the
        // query would not apply to it. The driver sends on the first poll, which `biased` orders.
        let (begun, answer, ended) = tokio::join!(
            biased;
            client.batch_execute(&begin),
            first_cell(&client, sql, params),
            client.batch_execute("COMMIT"),
        );
        let failure = |error| ReadFailure::of(&error, sql);
        begun.map_err(failure)?;
        let answer = answer.map_err(failure)?;
        ended.map_err(failure)?;
        Ok(answer)
    }

    async fn client(&self) -> Result<deadpool_postgres::Client, AdapterError> {
        match self.pool.get().await {
            Ok(client) => {
                self.connected.store(true, Ordering::Relaxed);
                Ok(client)
            }
            Err(PoolError::Backend(e)) if !self.connected.load(Ordering::Relaxed) => {
                Err(connect_failure(&e))
            }
            Err(e) => Err(AdapterError::msg(e.to_string())),
        }
    }
}

/// One round trip, unlike `Client::query`, which prepares the statement in another. Reads that are
/// polled together on one client also share theirs, and each still has its own error.
async fn read_rows(client: &deadpool_postgres::Client, sql: &str) -> Result<Vec<Row>, PgError> {
    client.query_typed(sql, &[]).await
}

/// The first column of the only row.
async fn read_value<T>(client: &deadpool_postgres::Client, sql: &str) -> Result<T, PgError>
where
    T: for<'a> FromSql<'a>,
{
    client.query_typed_one(sql, &[]).await?.try_get(0)
}

fn driver_error(error: PgError) -> AdapterError {
    AdapterError::msg(error.to_string())
}

struct PageRequest {
    limit: i64,
    offset: i64,
    with_count: bool,
}

async fn run_script(
    session: &PostgresSession,
    sql: &str,
    page_size: Option<i64>,
) -> Result<Vec<QueryExecutionResult>, AdapterError> {
    let statements = split_sql_statements(sql);
    if statements.is_empty() {
        return Ok(Vec::new());
    }
    let client = match session.client().await {
        Ok(client) => client,
        Err(err) => {
            let error = QueryError::new(QueryErrorCategory::Connection, err.to_string());
            return Ok(vec![error_result(
                sql,
                Utc::now().to_rfc3339(),
                Instant::now(),
                error,
            )]);
        }
    };
    let mut results = Vec::with_capacity(statements.len());
    for stmt in statements {
        let page = page_size.map(|limit| PageRequest {
            limit,
            offset: 0,
            with_count: true,
        });
        let result = run_statement(&client, &stmt, page).await;
        let failed = result.error.is_some();
        results.push(result);
        if failed {
            let _ = client.simple_query("ROLLBACK").await;
            break;
        }
    }
    Ok(results)
}

/// Runs one statement. With a `page`, a read-only statement fetches just that
/// page; anything that can't be paged (or fails when wrapped) runs as written
/// and returns every row.
async fn run_statement(
    client: &deadpool_postgres::Client,
    stmt: &str,
    page: Option<PageRequest>,
) -> QueryExecutionResult {
    let started = Instant::now();
    let timestamp = Utc::now().to_rfc3339();
    if let Some(page) = page {
        if let Some(paged) = paged_select_sql(stmt, page.limit, page.offset) {
            let bool_columns = bool_column_flags(client, &paged).await.unwrap_or_default();
            if let Ok(messages) = client.simple_query(&paged).await {
                let mut result = success_result(stmt, timestamp, started, messages, &bool_columns);
                result.page_size = Some(page.limit.max(1));
                result.page_offset = Some(page.offset.max(0));
                // A page's own row count says nothing about the query as a whole.
                result.affected_rows = None;
                if page.with_count {
                    result.total_rows = count_rows(client, stmt).await;
                    result.affected_rows = result.total_rows;
                }
                return result;
            }
        }
    }
    let bool_columns = bool_column_flags(client, stmt).await;
    match client.simple_query(stmt).await {
        Ok(messages) => success_result(
            stmt,
            timestamp,
            started,
            messages,
            &bool_columns.unwrap_or_default(),
        ),
        Err(err) => {
            // Inside a transaction a failed prepare aborts it, and `simple_query` then only says so.
            let cause = match bool_columns {
                Err(cause) if err.code() == Some(&SqlState::IN_FAILED_SQL_TRANSACTION) => cause,
                _ => err,
            };
            error_result(stmt, timestamp, started, query_error_from(&cause, stmt))
        }
    }
}

async fn count_rows(client: &deadpool_postgres::Client, stmt: &str) -> Option<u64> {
    let sql = count_select_sql(stmt)?;
    first_count(&client.simple_query(&sql).await.ok()?)
}

/// The simple query protocol returns untyped text, so prepare the statement to
/// learn which result columns are `bool`. Some statements run but can't be prepared,
/// so an error here is not a failure of the statement.
async fn bool_column_flags(
    client: &deadpool_postgres::Client,
    sql: &str,
) -> Result<Vec<bool>, tokio_postgres::Error> {
    let stmt = client.prepare(sql).await?;
    Ok(stmt
        .columns()
        .iter()
        .map(|c| *c.type_() == tokio_postgres::types::Type::BOOL)
        .collect())
}

fn success_result(
    sql: &str,
    timestamp: String,
    started: Instant,
    messages: Vec<tokio_postgres::SimpleQueryMessage>,
    bool_columns: &[bool],
) -> QueryExecutionResult {
    let collected = collect_simple(messages, bool_columns);
    QueryExecutionResult {
        id: format!("res_{}", Uuid::new_v4()),
        query: sql.to_string(),
        timestamp,
        execution_time_ms: started.elapsed().as_millis() as u64,
        affected_rows: Some(collected.affected_rows),
        matched_rows: None,
        columns: if collected.columns.is_empty() {
            None
        } else {
            Some(collected.columns)
        },
        column_keys: collected.column_keys,
        rows: Some(collected.rows),
        error: None,
        error_info: None,
        page_size: None,
        page_offset: None,
        total_rows: None,
    }
}

fn error_result(
    sql: &str,
    timestamp: String,
    started: Instant,
    error: QueryError,
) -> QueryExecutionResult {
    QueryExecutionResult {
        id: format!("res_{}", Uuid::new_v4()),
        query: sql.to_string(),
        timestamp,
        execution_time_ms: started.elapsed().as_millis() as u64,
        affected_rows: None,
        matched_rows: None,
        columns: None,
        column_keys: None,
        rows: None,
        error: Some(error.message.clone()),
        error_info: Some(error),
        page_size: None,
        page_offset: None,
        total_rows: None,
    }
}

fn referential_action(code: &str) -> Option<String> {
    match code {
        "a" => Some("NO ACTION".into()),
        "r" => Some("RESTRICT".into()),
        "c" => Some("CASCADE".into()),
        "n" => Some("SET NULL".into()),
        "d" => Some("SET DEFAULT".into()),
        _ => None,
    }
}

const SCHEMA_FINGERPRINT_SQL: &str = r#"
SELECT COALESCE(md5(string_agg(part, E'\n' ORDER BY kind, part)), '')
FROM (
  SELECT
    1::int AS kind,
    concat_ws(
      ':',
      n.nspname,
      c.relname,
      c.relkind,
      COALESCE(obj_description(c.oid, 'pg_class'), ''),
      CASE WHEN c.relkind IN ('v', 'm') THEN md5(COALESCE(pg_get_viewdef(c.oid), '')) ELSE '' END
    ) AS part
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
    AND c.relkind IN ('r', 'p', 'v', 'm')

  UNION ALL

  SELECT
    2,
    concat_ws(
      ':',
      n.nspname,
      c.relname,
      a.attnum::text,
      a.attname,
      a.atttypid::text,
      a.atttypmod::text,
      a.attnotnull::text,
      COALESCE(ad.oid::text, ''),
      COALESCE(col_description(c.oid, a.attnum), '')
    )
  FROM pg_attribute a
  JOIN pg_class c ON c.oid = a.attrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  LEFT JOIN pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
  WHERE a.attnum > 0
    AND NOT a.attisdropped
    AND n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
    AND c.relkind IN ('r', 'p', 'v', 'm')

  UNION ALL

  SELECT
    3,
    concat_ws(
      ':',
      n.nspname,
      c.relname,
      con.conname,
      con.contype,
      con.conkey::text,
      COALESCE(tn.nspname, ''),
      COALESCE(tgt.relname, ''),
      COALESCE(con.confkey::text, ''),
      COALESCE(con.confdeltype::text, ''),
      COALESCE(con.confupdtype::text, '')
    )
  FROM pg_constraint con
  JOIN pg_class c ON c.oid = con.conrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  LEFT JOIN pg_class tgt ON tgt.oid = con.confrelid
  LEFT JOIN pg_namespace tn ON tn.oid = tgt.relnamespace
  WHERE n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')

  UNION ALL

  SELECT
    4,
    concat_ws(
      ':',
      n.nspname,
      t.relname,
      i.relname,
      ix.indisunique::text,
      COALESCE(am.amname::text, ''),
      ix.indkey::text,
      ix.indoption::text,
      ix.indclass::text,
      ix.indcollation::text,
      ix.indisvalid::text,
      COALESCE(pg_get_expr(ix.indexprs, ix.indrelid), ''),
      COALESCE(pg_get_expr(ix.indpred, ix.indrelid), ''),
      COALESCE(i.reloptions::text, ''),
      i.reltablespace::text
    )
  FROM pg_index ix
  JOIN pg_class t ON t.oid = ix.indrelid
  JOIN pg_class i ON i.oid = ix.indexrelid
  JOIN pg_namespace n ON n.oid = t.relnamespace
  LEFT JOIN pg_am am ON am.oid = i.relam
  WHERE n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
    AND t.relkind IN ('r', 'p', 'm')

  UNION ALL

  SELECT
    5,
    concat_ws(':', n.nspname, t.typname, e.enumsortorder::text, e.enumlabel)
  FROM pg_enum e
  JOIN pg_type t ON t.oid = e.enumtypid
  JOIN pg_namespace n ON n.oid = t.typnamespace
  WHERE n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')

  UNION ALL

  SELECT
    6,
    concat_ws(
      ':',
      n.nspname,
      p.proname,
      p.oid::text,
      p.prokind::text,
      p.prolang::text,
      p.prorettype::text,
      p.proretset::text,
      COALESCE(p.proallargtypes::text, p.proargtypes::text),
      COALESCE(p.proargmodes::text, ''),
      COALESCE(p.proargnames::text, ''),
      COALESCE(pg_get_expr(p.proargdefaults, 0), ''),
      p.provolatile::text,
      p.proisstrict::text,
      p.prosecdef::text,
      p.proparallel::text,
      p.proleakproof::text,
      p.procost::text,
      p.prorows::text,
      md5(COALESCE(p.prosrc, '')),
      COALESCE(obj_description(p.oid, 'pg_proc'), '')
    )
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
    AND p.prokind IN ('f', 'p')
) catalog_parts
"#;

async fn schema_fingerprint(session: &PostgresSession) -> Result<String, AdapterError> {
    let client = session.client().await?;
    read_value(&client, SCHEMA_FINGERPRINT_SQL)
        .await
        .map_err(driver_error)
}

const TABLE_QUERY: &str = r#"
SELECT
  n.nspname::text AS schema_name,
  c.relname::text AS table_name,
  c.relkind::text AS kind,
  COALESCE(c.reltuples, 0)::bigint AS est_rows,
  COALESCE(pg_total_relation_size(c.oid), 0)::bigint AS size_bytes,
  COALESCE(obj_description(c.oid, 'pg_class'), '')::text AS comment,
  CASE WHEN c.relkind IN ('v', 'm') THEN pg_get_viewdef(c.oid, true)::text END AS view_sql
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
  AND c.relkind IN ('r', 'p', 'v', 'm')
ORDER BY n.nspname, c.relname
"#;

const COLUMN_QUERY: &str = r#"
SELECT
  n.nspname::text,
  c.relname::text,
  a.attname::text,
  pg_catalog.format_type(a.atttypid, a.atttypmod)::text,
  NOT a.attnotnull AS is_nullable,
  COALESCE(pg_get_expr(ad.adbin, ad.adrelid), '')::text AS default_value,
  COALESCE(col_description(c.oid, a.attnum), '')::text AS comment,
  COALESCE((
    SELECT array_agg(e.enumlabel::text ORDER BY e.enumsortorder)
    FROM pg_enum e
    WHERE e.enumtypid = CASE
      WHEN t.typtype = 'e' THEN t.oid
      WHEN et.typtype = 'e' THEN et.oid
      ELSE NULL
    END
  ), ARRAY[]::text[]) AS enum_values
FROM pg_attribute a
JOIN pg_class c ON c.oid = a.attrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_type t ON t.oid = a.atttypid
LEFT JOIN pg_type et ON et.oid = t.typelem
LEFT JOIN pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
WHERE a.attnum > 0
  AND NOT a.attisdropped
  AND n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
  AND c.relkind IN ('r', 'p', 'v', 'm')
ORDER BY n.nspname, c.relname, a.attnum
"#;

const PRIMARY_KEY_QUERY: &str = r#"
SELECT
  n.nspname::text,
  c.relname::text,
  a.attname::text
FROM pg_index i
JOIN pg_class c ON c.oid = i.indrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = ANY (i.indkey)
WHERE i.indisprimary
  AND n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
"#;

const FOREIGN_KEY_QUERY: &str = r#"
SELECT
  n.nspname::text,
  src.relname::text,
  src_att.attname::text,
  tn.nspname::text,
  tgt.relname::text,
  tgt_att.attname::text,
  COALESCE(confdeltype::text, ''),
  con.conname::text,
  COALESCE(confupdtype::text, '')
FROM pg_constraint con
JOIN pg_class src ON src.oid = con.conrelid
JOIN pg_namespace n ON n.oid = src.relnamespace
JOIN pg_class tgt ON tgt.oid = con.confrelid
JOIN pg_namespace tn ON tn.oid = tgt.relnamespace
JOIN unnest(con.conkey) WITH ORDINALITY AS src_cols(attnum, ord) ON true
JOIN unnest(con.confkey) WITH ORDINALITY AS tgt_cols(attnum, ord) ON src_cols.ord = tgt_cols.ord
JOIN pg_attribute src_att ON src_att.attrelid = src.oid AND src_att.attnum = src_cols.attnum
JOIN pg_attribute tgt_att ON tgt_att.attrelid = tgt.oid AND tgt_att.attnum = tgt_cols.attnum
WHERE con.contype = 'f'
  AND n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
  -- A key to a partitioned table adds one constraint per partition beside it, which cannot be
  -- dropped. A partition child's own copy has its parent on another table and stays.
  AND NOT EXISTS (
    SELECT 1 FROM pg_constraint parent
    WHERE parent.oid = con.conparentid AND parent.conrelid = con.conrelid
  )
"#;

/// The reads that need no other's answer, sent together. The ones with a default do not fail the
/// introspection.
struct FirstReads {
    version: String,
    server_version_num: i32,
    db_name: String,
    active_connections: i64,
    total_size: i64,
    languages: Vec<String>,
    tables: Result<Vec<Row>, PgError>,
    columns: Result<Vec<Row>, PgError>,
    primary_keys: Result<Vec<Row>, PgError>,
    foreign_keys: Result<Vec<Row>, PgError>,
}

impl FirstReads {
    async fn on(client: &deadpool_postgres::Client) -> Self {
        let (
            version,
            server_version_num,
            db_name,
            active_connections,
            total_size,
            languages,
            tables,
            columns,
            primary_keys,
            foreign_keys,
        ) = tokio::join!(
            read_value(client, "SELECT version()"),
            read_value::<String>(client, "SHOW server_version_num"),
            read_value(client, "SELECT current_database()"),
            read_value(client, "SELECT COUNT(*)::bigint FROM pg_stat_activity"),
            read_value(
                client,
                "SELECT pg_database_size(current_database())::bigint"
            ),
            read_rows(client, LANGUAGE_QUERY),
            read_rows(client, TABLE_QUERY),
            read_rows(client, COLUMN_QUERY),
            read_rows(client, PRIMARY_KEY_QUERY),
            read_rows(client, FOREIGN_KEY_QUERY),
        );
        Self {
            version: version.unwrap_or_else(|_| "PostgreSQL".to_string()),
            server_version_num: server_version_num
                .ok()
                .and_then(|v| v.trim().parse().ok())
                .unwrap_or(0),
            db_name: db_name.unwrap_or_else(|_| "postgres".to_string()),
            active_connections: active_connections.unwrap_or(0),
            total_size: total_size.unwrap_or(0),
            languages: languages
                .map(|rows| rows.iter().map(|row| row.get(0)).collect())
                .unwrap_or_default(),
            tables,
            columns,
            primary_keys,
            foreign_keys,
        }
    }

    fn lost_connection(&self) -> bool {
        [
            &self.tables,
            &self.columns,
            &self.primary_keys,
            &self.foreign_keys,
        ]
        .into_iter()
        .any(|read| read.as_ref().is_err_and(PgError::is_closed))
    }
}

async fn introspect(session: &PostgresSession) -> Result<DatabaseSchema, AdapterError> {
    let mut client = session.client().await?;
    let mut first = FirstReads::on(&client).await;
    // The pool cannot tell that the server dropped an idle connection until something is sent on it.
    if first.lost_connection() {
        drop(client);
        client = session.client().await?;
        first = FirstReads::on(&client).await;
    }
    let FirstReads {
        version,
        server_version_num,
        db_name,
        active_connections,
        total_size,
        languages,
        tables,
        columns,
        primary_keys,
        foreign_keys,
    } = first;
    let table_rows = tables.map_err(driver_error)?;
    let column_rows = columns.map_err(driver_error)?;
    let pk_rows = primary_keys.map_err(driver_error)?;
    let fk_rows = foreign_keys.map_err(driver_error)?;

    let (index_sql, routine_sql) = (
        index_query(server_version_num),
        routine_query(server_version_num),
    );
    let (index_rows, routine_rows) = tokio::join!(
        read_rows(&client, &index_sql),
        read_rows(&client, &routine_sql)
    );
    let index_rows = index_rows.map_err(driver_error)?;
    let routine_rows = routine_rows.map_err(driver_error)?;
    drop(client);

    use db_core::{
        column_foreign_keys, ColumnDefinition, ForeignKeyRef, IndexDefinition, TableSchema,
    };
    use std::collections::HashMap;

    let mut pk_set: HashMap<(String, String, String), ()> = HashMap::new();
    for row in &pk_rows {
        let schema: String = row.get(0);
        let table: String = row.get(1);
        let col: String = row.get(2);
        pk_set.insert((schema, table, col), ());
    }

    let mut key_rows = Vec::new();
    for row in &fk_rows {
        let schema: String = row.get(0);
        let table: String = row.get(1);
        let col: String = row.get(2);
        let target_schema: String = row.get(3);
        let target_table: String = row.get(4);
        let target_column: String = row.get(5);
        let confdeltype: String = row.get(6);
        let name: String = row.get(7);
        let confupdtype: String = row.get(8);
        key_rows.push((
            (schema, table),
            col,
            ForeignKeyRef {
                target_table,
                target_column,
                target_schema: if target_schema.is_empty() {
                    None
                } else {
                    Some(target_schema)
                },
                on_delete: referential_action(confdeltype.trim()),
                on_update: referential_action(confupdtype.trim()),
                name: Some(name),
                composite: None,
            },
        ));
    }
    let fks = column_foreign_keys(key_rows);

    let mut indexes: HashMap<(String, String), Vec<IndexDefinition>> = HashMap::new();
    let mut unique_cols: HashMap<(String, String, String), ()> = HashMap::new();
    for row in &index_rows {
        let Some(crate::objects::IndexRow {
            schema,
            table,
            index,
        }) = index_from_row(row)
        else {
            continue;
        };

        let single_plain_key = index.keys.len() == 1 && !index.keys[0].is_expression;
        if index.is_unique && single_plain_key && index.predicate.is_none() {
            unique_cols.insert(
                (schema.clone(), table.clone(), index.columns[0].clone()),
                (),
            );
        }
        indexes.entry((schema, table)).or_default().push(index);
    }

    let mut columns: HashMap<(String, String), Vec<ColumnDefinition>> = HashMap::new();
    for row in &column_rows {
        let schema: String = row.get(0);
        let table: String = row.get(1);
        let name: String = row.get(2);
        let data_type: String = row.get(3);
        let is_nullable: bool = row.get(4);
        let default_value: String = row.get(5);
        let comment: String = row.get(6);
        let enum_values: Vec<String> = row.try_get(7).unwrap_or_default();
        let key = (schema.clone(), table.clone(), name.clone());
        columns
            .entry((schema.clone(), table.clone()))
            .or_default()
            .push(ColumnDefinition {
                name: name.clone(),
                data_type,
                is_primary: Some(pk_set.contains_key(&key)),
                is_nullable: Some(is_nullable),
                is_unique: Some(unique_cols.contains_key(&key) && !pk_set.contains_key(&key)),
                default_value: if default_value.is_empty() {
                    None
                } else {
                    Some(default_value)
                },
                comment: if comment.is_empty() {
                    None
                } else {
                    Some(comment)
                },
                enum_values: if enum_values.is_empty() {
                    None
                } else {
                    Some(enum_values)
                },
                foreign_key: fks
                    .get(&((key.0.clone(), key.1.clone()), key.2.clone()))
                    .cloned(),
                generated: None,
                on_update: None,
                identity: None,
                default_constraint: None,
                persisted: None,
                collation: None,
            });
    }

    let now = Utc::now().to_rfc3339();
    let mut tables = Vec::new();
    for row in &table_rows {
        let schema: String = row.get(0);
        let name: String = row.get(1);
        let kind: String = row.get(2);
        let est_rows: i64 = row.get(3);
        let size_bytes: i64 = row.get(4);
        let comment: String = row.get(5);
        let view_sql: Option<String> = row.get(6);
        let id = format!("{schema}.{name}");
        tables.push(TableSchema {
            id: id.clone(),
            name: name.clone(),
            schema: schema.clone(),
            description: if comment.is_empty() {
                None
            } else {
                Some(comment)
            },
            row_count: est_rows,
            size_mb: (size_bytes as f64) / (1024.0 * 1024.0),
            tags: Vec::new(),
            columns: columns
                .remove(&(schema.clone(), name.clone()))
                .unwrap_or_default(),
            indexes: indexes.remove(&(schema, name)).unwrap_or_default(),
            created_at: now.clone(),
            updated_at: now.clone(),
            is_view: Some(kind == "v" || kind == "m"),
            view_sql,
            is_materialized: if kind == "m" { Some(true) } else { None },
            sql_security: None,
            managed: None,
            rows_read_only: None,
            row_security: None,
            policies: None,
            view_options: None,
        });
    }

    Ok(DatabaseSchema {
        id: db_name.clone(),
        name: db_name,
        dialect: DatabaseDialect::PostgreSQL,
        version,
        connection_host: String::new(),
        connection_port: 0,
        environment: db_core::Environment::Development,
        status: ConnectionStatus::Connected,
        tables,
        routines: routine_rows.iter().filter_map(routine_from_row).collect(),
        languages,
        server_version_num: if server_version_num > 0 {
            Some(server_version_num)
        } else {
            None
        },
        total_size_mb: (total_size as f64) / (1024.0 * 1024.0),
        active_connections,
        queries_per_second: 0.0,
        paradigm: db_core::Paradigm::Relational,
        collections: vec![],
    })
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::AtomicBool;

    use db_core::{ConnectConfig, DatabaseDialect, SslMode as AppSslMode};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;
    use tokio_postgres::config::SslMode;

    use super::{
        create_pool, referential_action, tokio_ssl_mode, PostgresSession, SCHEMA_FINGERPRINT_SQL,
    };

    #[test]
    fn maps_referential_action_codes() {
        assert_eq!(referential_action("a").as_deref(), Some("NO ACTION"));
        assert_eq!(referential_action("r").as_deref(), Some("RESTRICT"));
        assert_eq!(referential_action("c").as_deref(), Some("CASCADE"));
        assert_eq!(referential_action("n").as_deref(), Some("SET NULL"));
        assert_eq!(referential_action("d").as_deref(), Some("SET DEFAULT"));
        assert_eq!(referential_action(""), None);
        assert_eq!(referential_action("x"), None);
    }

    #[test]
    fn maps_app_ssl_mode_to_tokio() {
        assert_eq!(tokio_ssl_mode(AppSslMode::Disabled), SslMode::Disable);
        assert_eq!(tokio_ssl_mode(AppSslMode::Require), SslMode::Require);
        assert_eq!(tokio_ssl_mode(AppSslMode::Enabled), SslMode::Require);
        assert!(AppSslMode::Require.danger_accept_invalid_certs());
        assert!(!AppSslMode::Enabled.danger_accept_invalid_certs());
    }

    #[test]
    fn fingerprint_sql_covers_structure_not_table_stats() {
        assert!(SCHEMA_FINGERPRINT_SQL.contains("pg_attribute"));
        assert!(SCHEMA_FINGERPRINT_SQL.contains("pg_constraint"));
        assert!(SCHEMA_FINGERPRINT_SQL.contains("pg_index"));
        assert!(SCHEMA_FINGERPRINT_SQL.contains("pg_enum"));
        assert!(SCHEMA_FINGERPRINT_SQL.contains("pg_proc"));
        assert!(SCHEMA_FINGERPRINT_SQL.contains("indpred"));
        assert!(SCHEMA_FINGERPRINT_SQL.contains("pg_get_viewdef"));
        assert!(!SCHEMA_FINGERPRINT_SQL.contains("idx_scan"));
        assert!(!SCHEMA_FINGERPRINT_SQL.contains("pg_relation_size"));
        assert!(!SCHEMA_FINGERPRINT_SQL.contains("reltuples"));
        assert!(!SCHEMA_FINGERPRINT_SQL.contains("pg_total_relation_size"));
        assert!(!SCHEMA_FINGERPRINT_SQL.contains("pg_database_size"));
    }

    #[tokio::test]
    async fn a_new_connection_that_fails_later_keeps_the_pool_wording() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let cfg = ConnectConfig {
            dialect: DatabaseDialect::PostgreSQL,
            host: "127.0.0.1".into(),
            port: listener.local_addr().unwrap().port(),
            database: "postgres".into(),
            user: "postgres".into(),
            password: "postgres".into(),
            ssl_mode: AppSslMode::Disabled,
            pool_size: 2,
            params: Default::default(),
        };
        // Accepts one login, then stops listening.
        let server = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            drop(listener);
            let mut startup = [0; 512];
            assert!(socket.read(&mut startup).await.unwrap() > 0);
            // AuthenticationOk, then ReadyForQuery.
            socket
                .write_all(b"R\0\0\0\x08\0\0\0\0Z\0\0\0\x05I")
                .await
                .unwrap();
            socket
        });
        let session = PostgresSession {
            pool: create_pool(&cfg, &[]).unwrap(),
            connected: AtomicBool::new(false),
        };
        let held = session.client().await.unwrap();
        let _socket = server.await.unwrap();
        let error = session.client().await.err().unwrap();
        assert_eq!(
            error.to_string(),
            "Error occurred while creating a new object: error connecting to server"
        );
        drop(held);
    }
}
