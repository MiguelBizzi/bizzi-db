use std::time::Duration;

use async_trait::async_trait;
use db_core::{AdapterError, ConnectConfig};
use db_postgres::{PostgresAdapter, PostgresSession, ReadFailure};
use serde_json::Value;
use tokio::sync::Mutex;

use crate::adapter::{CONNECT_TIMEOUT, EXTRA_ROOTS};
use crate::endpoint;

const STATEMENT_TIMEOUT: Duration = Duration::from_secs(5);

/// Reading a policy waits for a table that a transaction in the editor has altered, so a held lock
/// gives up early instead of stalling every schema check until the user commits.
const LOCK_TIMEOUT: Duration = Duration::from_secs(1);

/// Answers one read; a trait so that tests need no server.
#[async_trait]
pub(crate) trait Source: Send + Sync {
    /// The first column of the first row, `None` without rows.
    async fn read(&self, sql: &str, params: &[&str]) -> Result<Option<String>, ReadFailure>;
}

#[async_trait]
impl Source for PostgresSession {
    async fn read(&self, sql: &str, params: &[&str]) -> Result<Option<String>, ReadFailure> {
        self.read_only(sql, params, STATEMENT_TIMEOUT, LOCK_TIMEOUT)
            .await
    }
}

/// Runs the catalog reads on a connection of its own. The session's pool also holds the
/// connections the SQL editor uses, and a `COMMIT` or `ROLLBACK` there would end a transaction the
/// user left open.
pub(crate) struct CatalogReader {
    cfg: ConnectConfig,
    /// Longer than the server-side limits of one read, so it only ends reads that get no reply.
    timeout: Duration,
    /// `None` until the first read, and again after one that got no reply.
    source: Mutex<Option<Box<dyn Source>>>,
}

impl CatalogReader {
    pub(crate) fn new(cfg: &ConnectConfig) -> Self {
        Self {
            cfg: ConnectConfig {
                pool_size: 1,
                ..cfg.clone()
            },
            timeout: CONNECT_TIMEOUT,
            source: Mutex::default(),
        }
    }

    fn open(&self) -> Result<Box<dyn Source>, AdapterError> {
        let session = PostgresAdapter.session_with_roots(&self.cfg, EXTRA_ROOTS)?;
        Ok(Box::new(session))
    }

    /// `sql` returns one row with one `text` column of JSON. A read that got no reply in time fails
    /// as `Disconnected`.
    pub(crate) async fn read(&self, sql: &str) -> Result<Value, ReadFailure> {
        self.read_with(sql, &[]).await
    }

    /// `params` are the text parameters of `sql`.
    pub(crate) async fn read_with(&self, sql: &str, params: &[&str]) -> Result<Value, ReadFailure> {
        let mut slot = self.source.lock().await;
        let (mut source, reused) = match slot.take() {
            Some(source) => (source, true),
            None => (self.open().map_err(ReadFailure::Disconnected)?, false),
        };
        let read = async {
            match query_json(source.as_ref(), sql, params).await {
                // The connection may have been dropped while it was idle. A new pool, because only
                // one that has never connected says why it cannot.
                Err(ReadFailure::Disconnected(_)) if reused => {
                    source = self.open().map_err(ReadFailure::Disconnected)?;
                    query_json(source.as_ref(), sql, params).await
                }
                result => result,
            }
        };
        let result = tokio::time::timeout(self.timeout, read).await;
        match result {
            Ok(result) => {
                *slot = Some(source);
                result
            }
            Err(_) => Err(ReadFailure::Disconnected(AdapterError::msg(
                endpoint::timed_out(&self.cfg.host),
            ))),
        }
    }
}

async fn query_json(source: &dyn Source, sql: &str, params: &[&str]) -> Result<Value, ReadFailure> {
    let unusable = |message: String| ReadFailure::Refused(AdapterError::msg(message));
    let cell = source
        .read(sql, params)
        .await?
        .ok_or_else(|| unusable("empty result".into()))?;
    serde_json::from_str(&cell).map_err(|error| unusable(error.to_string()))
}

#[cfg(test)]
pub(crate) mod tests {
    use std::time::{Duration, Instant};

    use db_core::{ConnectConfig, DatabaseDialect, SslMode};
    use db_postgres::ReadFailure;
    use serde_json::json;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;
    use tokio::sync::Mutex;

    use super::CatalogReader;
    use crate::endpoint::timed_out;
    use crate::session::fake::FakeSession;

    fn config(port: u16, user: &str) -> ConnectConfig {
        ConnectConfig {
            dialect: DatabaseDialect::Supabase,
            host: "127.0.0.1".into(),
            port,
            database: "postgres".into(),
            user: user.into(),
            password: user.into(),
            ssl_mode: SslMode::Require,
            pool_size: 8,
            params: Default::default(),
        }
    }

    /// Reads from `fake` and never opens a connection.
    pub(crate) fn reader(fake: FakeSession) -> CatalogReader {
        CatalogReader {
            source: Mutex::new(Some(Box::new(fake))),
            ..CatalogReader::new(&config(0, "postgres"))
        }
    }

    /// Connects to `port` and gives up on an unanswered read at once.
    pub(crate) fn silent_reader(port: u16) -> CatalogReader {
        CatalogReader {
            timeout: Duration::from_millis(50),
            ..CatalogReader::new(&config(port, "postgres"))
        }
    }

    /// Reads the local seed as `user`, whose password is the same word.
    pub(crate) fn seed_reader(user: &str) -> CatalogReader {
        let var = |name: &str, default: &str| {
            std::env::var(format!("TEST_SUPABASE_{name}")).unwrap_or_else(|_| default.into())
        };
        let port = var("PORT", "5434").parse().expect("TEST_SUPABASE_PORT");
        CatalogReader::new(&ConnectConfig {
            host: var("HOST", "127.0.0.1"),
            database: var("DB", "postgres"),
            ssl_mode: SslMode::Disabled,
            ..config(port, user)
        })
    }

    #[test]
    fn it_uses_the_settings_of_the_session_with_one_connection() {
        let given = config(4321, "someone");
        let used = CatalogReader::new(&given).cfg;
        assert_eq!(used.pool_size, 1);
        assert_eq!(
            (used.host, used.port, used.user, used.password),
            (given.host, given.port, given.user, given.password)
        );
        assert_eq!(used.database, given.database);
        assert_eq!(used.ssl_mode, SslMode::Require);
    }

    #[tokio::test]
    async fn a_read_without_rows_is_an_error() {
        let fake = FakeSession {
            answers: vec![("SELECT facts", Ok(json!([])))],
            ..FakeSession::default()
        };
        let error = reader(fake).read("SELECT facts").await.unwrap_err();
        assert_eq!(error.to_string(), "empty result");
    }

    #[tokio::test]
    async fn a_read_reports_the_error_of_its_query() {
        let fake = FakeSession {
            answers: vec![("SELECT facts", Err("permission denied".into()))],
            ..FakeSession::default()
        };
        let error = reader(fake).read("SELECT facts").await.unwrap_err();
        assert_eq!(error.to_string(), "permission denied");
    }

    #[tokio::test]
    async fn a_server_that_goes_silent_fails_every_read_without_blocking_the_next() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let reader = silent_reader(port);
        let reads = async { tokio::join!(reader.read("SELECT 1"), reader.read("SELECT 1")) };
        let (first, second) = tokio::time::timeout(Duration::from_secs(5), reads)
            .await
            .expect("no read is left waiting");
        for result in [first, second] {
            assert_eq!(result.unwrap_err().to_string(), timed_out("127.0.0.1"));
        }
        assert!(reader.source.lock().await.is_none());
    }

    fn assert_unreached(error: &ReadFailure) {
        assert!(matches!(error, ReadFailure::Disconnected(_)), "{error:?}");
        let text = error.to_string();
        assert!(
            text.starts_with("Could not reach the server: ") && text.contains("refused"),
            "{text}"
        );
        assert!(!format!("{error:?}").contains("s3cret-value"), "{error:?}");
    }

    fn unencrypted(port: u16) -> ConnectConfig {
        ConnectConfig {
            ssl_mode: SslMode::Disabled,
            password: "s3cret-value".into(),
            ..config(port, "postgres")
        }
    }

    #[tokio::test]
    async fn a_server_that_cannot_be_reached_says_so() {
        let closed = {
            let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            listener.local_addr().unwrap().port()
        };
        let reader = CatalogReader::new(&unencrypted(closed));
        assert_unreached(&reader.read("SELECT 1").await.unwrap_err());
    }

    #[tokio::test]
    async fn a_server_lost_after_the_first_connection_says_so_too() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let reader = CatalogReader::new(&unencrypted(listener.local_addr().unwrap().port()));
        // Accepts one login, then closes it and stops listening.
        tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            drop(listener);
            let mut startup = [0; 512];
            assert!(socket.read(&mut startup).await.unwrap() > 0);
            // AuthenticationOk, then ReadyForQuery.
            socket
                .write_all(b"R\0\0\0\x08\0\0\0\0Z\0\0\0\x05I")
                .await
                .unwrap();
        });
        reader.read("SELECT 1").await.unwrap_err();
        for _ in 0..2 {
            assert_unreached(&reader.read("SELECT 1").await.unwrap_err());
        }
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn a_read_names_the_schema_a_role_cannot_read() {
        let reader = seed_reader("limited");
        for sql in [
            "SELECT to_json(count(*))::text FROM auth.users",
            "SELECT to_json(count(*))::text FROM auth.users WHERE email <> E'\\n'",
        ] {
            let error = reader.read(sql).await.unwrap_err();
            assert_eq!(error.to_string(), "permission denied for schema auth");
        }
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn a_refused_login_counts_as_no_connection() {
        let reader = CatalogReader::new(&ConnectConfig {
            password: "wrong".into(),
            ..seed_reader("postgres").cfg
        });
        let error = reader.read("SELECT 1").await.unwrap_err();
        assert!(matches!(error, ReadFailure::Disconnected(_)), "{error:?}");
        assert!(error.to_string().starts_with("FATAL 28P01"), "{error}");
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn a_connection_that_ends_during_a_read_is_replaced_once() {
        let ends_itself = "SELECT to_json(pg_terminate_backend(pg_backend_pid()))::text";
        let reader = seed_reader("postgres");
        for _ in 0..2 {
            let error = reader.read(ends_itself).await.unwrap_err();
            assert!(matches!(error, ReadFailure::Disconnected(_)), "{error:?}");
            assert_eq!(
                reader.read("SELECT to_json(1)::text").await.unwrap(),
                json!(1)
            );
        }
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn a_read_is_stopped_by_its_time_limit_and_the_next_one_works() {
        let reader = seed_reader("postgres");
        let started = Instant::now();
        let error = reader
            .read("SELECT to_json(pg_sleep(9)::text)::text")
            .await
            .unwrap_err();
        assert_eq!(
            error.to_string(),
            "canceling statement due to statement timeout"
        );
        assert!(started.elapsed() < Duration::from_secs(8));
        let value = reader.read("SELECT to_json(1)::text").await.unwrap();
        assert_eq!(value, json!(1));
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn a_read_cannot_write_and_has_both_limits() {
        let reader = seed_reader("postgres");
        let error = reader
            .read("CREATE TABLE public.bizzi_reader (one int)")
            .await
            .unwrap_err();
        assert_eq!(
            error.to_string(),
            "cannot execute CREATE TABLE in a read-only transaction"
        );
        let limits = "SELECT json_build_array(current_setting('statement_timeout'), \
                      current_setting('lock_timeout'))::text";
        assert_eq!(reader.read(limits).await.unwrap(), json!(["5s", "1s"]));
    }
}
