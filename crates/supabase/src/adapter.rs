use std::future::Future;
use std::time::Duration;

use async_trait::async_trait;
use db_core::{Adapter, AdapterError, ConnectConfig, Session};
use db_postgres::PostgresAdapter;

use crate::endpoint;
use crate::reader::CatalogReader;
use crate::session::SupabaseSession;

/// The pool sets no limit, so a server that never replies would leave Connect waiting for good.
pub(crate) const CONNECT_TIMEOUT: Duration = Duration::from_secs(15);

/// Supabase signs its database and pooler certificates with its own root, which no system trusts.
pub(crate) const EXTRA_ROOTS: &[&[u8]] = &[include_bytes!("../certs/prod-ca-2021.crt")];

pub struct SupabaseAdapter;

#[async_trait]
impl Adapter for SupabaseAdapter {
    async fn test_connection(&self, cfg: &ConnectConfig) -> Result<(u64, String), AdapterError> {
        test_within(cfg, CONNECT_TIMEOUT).await
    }

    async fn connect(&self, cfg: &ConnectConfig) -> Result<Box<dyn Session>, AdapterError> {
        connect_within(cfg, CONNECT_TIMEOUT).await
    }
}

async fn test_within(cfg: &ConnectConfig, limit: Duration) -> Result<(u64, String), AdapterError> {
    check(cfg)?;
    within(limit, &cfg.host, async {
        PostgresAdapter
            .test_connection_with_roots(cfg, EXTRA_ROOTS)
            .await
            .map_err(|error| hinted(cfg, error.to_string()))
    })
    .await
}

async fn connect_within(
    cfg: &ConnectConfig,
    limit: Duration,
) -> Result<Box<dyn Session>, AdapterError> {
    check(cfg)?;
    within(limit, &cfg.host, async {
        let inner = PostgresAdapter
            .connect_with_roots(cfg, EXTRA_ROOTS)
            .await
            .map_err(|error| hinted(cfg, error.to_string()))?;
        probe(inner.as_ref())
            .await
            .map_err(|message| hinted(cfg, message))?;
        let [reader, details, users] = std::array::from_fn(|_| CatalogReader::new(cfg));
        let session = SupabaseSession::new(inner, reader, details, users);
        Ok(Box::new(session) as Box<dyn Session>)
    })
    .await
}

async fn within<T>(
    limit: Duration,
    host: &str,
    work: impl Future<Output = Result<T, AdapterError>>,
) -> Result<T, AdapterError> {
    tokio::time::timeout(limit, work)
        .await
        .unwrap_or_else(|_| Err(AdapterError::msg(endpoint::timed_out(host))))
}

fn check(cfg: &ConnectConfig) -> Result<(), AdapterError> {
    endpoint::check(&cfg.host, cfg.port, &cfg.user).map_err(AdapterError::msg)
}

fn hinted(cfg: &ConnectConfig, message: String) -> AdapterError {
    AdapterError::msg(endpoint::with_hint(&cfg.host, message))
}

/// The pool opens lazily, and `execute` reports a failed connection inside the result.
async fn probe(session: &dyn Session) -> Result<(), String> {
    let results = session
        .execute("SELECT 1", None)
        .await
        .map_err(|error| error.to_string())?;
    match results.into_iter().find_map(|result| result.error) {
        Some(error) => Err(error),
        None => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;
    use std::time::Duration;

    use db_core::{Adapter, ConnectConfig, DatabaseDialect, SslMode};
    use db_postgres::never_reached;
    use serde_json::json;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    use super::{
        connect_within, probe, test_within, SupabaseAdapter, CONNECT_TIMEOUT, EXTRA_ROOTS,
    };
    use crate::endpoint::timed_out;
    use crate::session::fake::FakeSession;

    // The empty label cannot resolve, so a lost refusal still reaches no server.
    const POOLER: &str = ".pooler.supabase.com";

    fn config(port: u16, user: &str) -> ConnectConfig {
        ConnectConfig {
            dialect: DatabaseDialect::Supabase,
            host: POOLER.into(),
            port,
            database: "postgres".into(),
            user: user.into(),
            password: "s3cret-value".into(),
            ssl_mode: SslMode::Require,
            pool_size: 4,
            params: BTreeMap::new(),
        }
    }

    #[test]
    fn embedded_root_parses() {
        for root in EXTRA_ROOTS {
            native_tls::Certificate::from_pem(root).expect("a PEM certificate");
        }
        assert_eq!(EXTRA_ROOTS.len(), 1);
    }

    #[tokio::test]
    async fn a_refused_endpoint_fails_before_any_connection() {
        let refused = [
            (config(6543, "postgres.abc"), "Use port 5432."),
            (config(5432, "postgres"), "The shared pooler needs"),
        ];
        for (cfg, start) in refused {
            let connect = SupabaseAdapter.connect(&cfg).await.err().unwrap();
            let test = SupabaseAdapter.test_connection(&cfg).await.unwrap_err();
            for error in [connect.to_string(), test.to_string()] {
                assert!(error.starts_with(start), "{error}");
                assert!(!error.contains("s3cret-value"), "{error}");
            }
        }
    }

    #[tokio::test]
    async fn the_probe_reports_the_error_inside_the_result() {
        let fake = FakeSession {
            answers: vec![("SELECT 1", Err("no route to host".into()))],
            ..FakeSession::default()
        };
        assert_eq!(probe(&fake).await, Err("no route to host".to_string()));
    }

    #[tokio::test]
    async fn the_probe_reports_a_failed_call() {
        let fake = FakeSession::default();
        assert_eq!(
            probe(&fake).await,
            Err("no answer for SELECT 1".to_string())
        );
    }

    #[tokio::test]
    async fn the_probe_passes_a_server_that_answers() {
        let fake = FakeSession {
            answers: vec![("SELECT 1", Ok(json!([{ "one": 1 }])))],
            ..FakeSession::default()
        };
        let calls = fake.calls.clone();
        assert_eq!(probe(&fake).await, Ok(()));
        assert_eq!(*calls.lock().unwrap(), ["execute SELECT 1 None"]);
    }

    fn local(host: &str, port: u16) -> ConnectConfig {
        ConnectConfig {
            host: host.into(),
            ssl_mode: SslMode::Disabled,
            ..config(port, "postgres")
        }
    }

    async fn errors(cfg: &ConnectConfig) -> [String; 2] {
        [
            SupabaseAdapter
                .connect(cfg)
                .await
                .err()
                .unwrap()
                .to_string(),
            SupabaseAdapter
                .test_connection(cfg)
                .await
                .unwrap_err()
                .to_string(),
        ]
    }

    /// A server that reads the startup message and answers it with an error.
    async fn refusing_server(code: &'static str, message: &'static str) -> u16 {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            while let Ok((mut socket, _)) = listener.accept().await {
                let mut startup = [0; 512];
                assert!(socket.read(&mut startup).await.unwrap() > 0);
                let fields = format!("SFATAL\0VFATAL\0C{code}\0M{message}\0\0");
                let mut reply = vec![b'E'];
                reply.extend((fields.len() as u32 + 4).to_be_bytes());
                reply.extend(fields.as_bytes());
                socket.write_all(&reply).await.unwrap();
            }
        });
        port
    }

    #[tokio::test]
    async fn a_refused_port_and_a_failed_lookup_both_count_as_unreached() {
        let closed = {
            let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            listener.local_addr().unwrap().port()
        };
        for cfg in [local("127.0.0.1", closed), local("db.bizzi.invalid", 5432)] {
            for error in errors(&cfg).await {
                assert!(never_reached(&error), "{error}");
            }
        }
    }

    #[tokio::test]
    async fn a_wrong_password_or_database_counts_as_reached() {
        let answers = [
            ("28P01", "password authentication failed"),
            ("3D000", "database does not exist"),
        ];
        for (code, message) in answers {
            let port = refusing_server(code, message).await;
            for error in errors(&local("127.0.0.1", port)).await {
                assert!(!never_reached(&error), "{error}");
                assert_eq!(error, format!("FATAL {code}: {message}"));
                assert!(!error.contains("s3cret-value"), "{error}");
            }
        }
    }

    #[tokio::test]
    async fn an_unreached_direct_host_carries_the_ipv6_hint() {
        let hint = "This host may only be reachable over IPv6. If your network has no IPv6, use the session pooler string from Connect in your Supabase dashboard.";
        for error in errors(&local("db..supabase.co", 5432)).await {
            assert!(error.ends_with(hint), "{error}");
        }
    }

    #[tokio::test]
    async fn a_server_that_never_replies_times_out() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let cfg = local("127.0.0.1", listener.local_addr().unwrap().port());
        let limit = Duration::from_millis(50);
        let errors = [
            connect_within(&cfg, limit).await.err().unwrap().to_string(),
            test_within(&cfg, limit).await.unwrap_err().to_string(),
        ];
        assert_eq!(errors, [timed_out("127.0.0.1"), timed_out("127.0.0.1")]);
    }

    #[test]
    fn the_message_states_the_limit_in_use() {
        let seconds = format!("within {} seconds", CONNECT_TIMEOUT.as_secs());
        assert!(timed_out("127.0.0.1").contains(&seconds));
    }
}
