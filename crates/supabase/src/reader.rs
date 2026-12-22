use std::time::Duration;

use db_core::{AdapterError, ConnectConfig, Session};
use db_postgres::PostgresAdapter;
use serde_json::Value;
use tokio::sync::Mutex;

use crate::adapter::{CONNECT_TIMEOUT, EXTRA_ROOTS};
use crate::endpoint;

/// How the pool words a new connection that fails, once it has opened one before.
const POOL_COULD_NOT_CONNECT: &str = "Error occurred while creating a new object: ";

/// Runs the catalog reads on a connection of its own. The session's pool also holds the
/// connections the SQL editor uses, and a `COMMIT` or `ROLLBACK` there would end a transaction the
/// user left open.
pub(crate) struct CatalogReader {
    cfg: ConnectConfig,
    /// Longer than the server-side limits of one read, so it only ends reads that get no reply.
    timeout: Duration,
    /// `None` until the first read, and again after one that got no reply.
    session: Mutex<Option<Box<dyn Session>>>,
}

impl CatalogReader {
    pub(crate) fn new(cfg: &ConnectConfig) -> Self {
        Self {
            cfg: ConnectConfig {
                pool_size: 1,
                ..cfg.clone()
            },
            timeout: CONNECT_TIMEOUT,
            session: Mutex::default(),
        }
    }

    async fn connect(&self) -> Result<Box<dyn Session>, AdapterError> {
        PostgresAdapter
            .connect_with_roots(&self.cfg, EXTRA_ROOTS)
            .await
    }

    /// Whether the server was not reached or did not reply, so another read would end the same way.
    pub(crate) fn got_no_answer(&self, error: &AdapterError) -> bool {
        let message = error.to_string();
        db_postgres::never_reached(&message) || message == endpoint::timed_out(&self.cfg.host)
    }

    /// `sql` returns one row with one `text` column of JSON, named `json`.
    pub(crate) async fn read(&self, sql: &str) -> Result<Value, AdapterError> {
        let mut slot = self.session.lock().await;
        let (mut session, reused) = match slot.take() {
            Some(session) => (session, true),
            None => (self.connect().await?, false),
        };
        let read = async {
            match query_json(session.as_ref(), sql).await {
                // Only a pool that has never connected says why it cannot.
                Err(error) if reused && error.to_string().starts_with(POOL_COULD_NOT_CONNECT) => {
                    session = self.connect().await?;
                    query_json(session.as_ref(), sql).await
                }
                result => result,
            }
        };
        let result = tokio::time::timeout(self.timeout, read).await;
        match result {
            Ok(result) => {
                *slot = Some(session);
                result
            }
            Err(_) => Err(AdapterError::msg(endpoint::timed_out(&self.cfg.host))),
        }
    }
}

async fn query_json(session: &dyn Session, sql: &str) -> Result<Value, AdapterError> {
    let results = session.execute(&read_only(sql), None).await?;
    if let Some(failed) = results.iter().find(|result| result.error.is_some()) {
        // The driver prepares each statement first, so an unknown or forbidden name aborts the
        // transaction before the run that would report it. Inside a string, `sql` prepares fine and
        // fails when it runs, still under the time limit.
        let aborted = failed
            .error_info
            .as_ref()
            .is_some_and(|info| info.code.as_deref() == Some("25P02"));
        let explained = if aborted {
            let quoted = sql.replace('\'', "''").replace('\\', "\\\\");
            let explain = format!("SELECT query_to_xml(E'{quoted}', true, true, '')");
            session.execute(&read_only(&explain), None).await?
        } else {
            Vec::new()
        };
        let error = explained.into_iter().find_map(|result| result.error);
        return Err(AdapterError::msg(
            error.or_else(|| failed.error.clone()).unwrap_or_default(),
        ));
    }
    // The statement that sets the limits returns a row too.
    let cell = results
        .iter()
        .find_map(|result| result.rows.as_ref()?.first()?.get("json"))
        .and_then(Value::as_str)
        .ok_or_else(|| AdapterError::msg("empty result"))?;
    serde_json::from_str(cell).map_err(|error| AdapterError::msg(error.to_string()))
}

/// Reading a policy waits for a table that a transaction in the editor has altered, so a held lock
/// gives up early instead of stalling every schema check until the user commits.
fn read_only(sql: &str) -> String {
    format!(
        "BEGIN READ ONLY; SELECT set_config('statement_timeout', '5s', true), \
         set_config('lock_timeout', '1s', true); {sql}; COMMIT;"
    )
}

#[cfg(test)]
pub(crate) mod tests {
    use std::time::Duration;

    use db_core::{AdapterError, ConnectConfig, DatabaseDialect, SslMode};
    use serde_json::json;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;
    use tokio::sync::Mutex;

    use super::{query_json, CatalogReader};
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
            session: Mutex::new(Some(Box::new(fake))),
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
    async fn a_read_is_read_only_and_has_a_time_limit() {
        let fake = FakeSession {
            answers: vec![(
                "SELECT facts",
                Ok(json!([{ "json": json!({ "a": 1 }).to_string() }])),
            )],
            ..FakeSession::default()
        };
        let calls = fake.calls.clone();
        let value = reader(fake).read("SELECT facts").await.unwrap();
        assert_eq!(value, json!({ "a": 1 }));
        assert_eq!(
            *calls.lock().unwrap(),
            ["execute BEGIN READ ONLY; \
                 SELECT set_config('statement_timeout', '5s', true), \
                 set_config('lock_timeout', '1s', true); SELECT facts; COMMIT; None"]
        );
    }

    #[tokio::test]
    async fn the_row_of_the_limits_is_never_the_answer() {
        let fake = FakeSession {
            answers: vec![("SELECT facts", Ok(json!([])))],
            ..FakeSession::default()
        };
        let error = reader(fake).read("SELECT facts").await.unwrap_err();
        assert_eq!(error.to_string(), "empty result");
    }

    #[tokio::test]
    async fn a_read_fails_on_a_result_error() {
        let fake = FakeSession {
            answers: vec![("SELECT facts", Err("permission denied".into()))],
            ..FakeSession::default()
        };
        let error = reader(fake).read("SELECT facts").await.unwrap_err();
        assert_eq!(error.to_string(), "permission denied");
    }

    #[tokio::test]
    async fn a_read_reports_the_error_behind_an_aborted_transaction() {
        let fake = FakeSession {
            answers: vec![
                (
                    "query_to_xml(E'SELECT ''a\\\\n''', true, true, '')",
                    Err("permission denied for schema auth".into()),
                ),
                ("BEGIN", Err("current transaction is aborted".into())),
            ],
            ..FakeSession::default()
        };
        let calls = fake.calls.clone();
        let error = query_json(&fake, "SELECT 'a\\n'").await.unwrap_err();
        assert_eq!(error.to_string(), "permission denied for schema auth");
        assert!(calls.lock().unwrap()[1].starts_with(
            "execute BEGIN READ ONLY; SELECT set_config('statement_timeout', '5s', true),"
        ));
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
        assert!(reader.session.lock().await.is_none());
    }

    fn assert_unreached(error: &AdapterError) {
        let text = error.to_string();
        assert!(
            text.starts_with("Could not reach the server: Connection refused"),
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
}
