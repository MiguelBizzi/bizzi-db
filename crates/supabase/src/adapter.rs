use async_trait::async_trait;
use db_core::{Adapter, AdapterError, ConnectConfig, Session};
use db_postgres::PostgresAdapter;

use crate::endpoint;
use crate::session::SupabaseSession;

pub struct SupabaseAdapter;

#[async_trait]
impl Adapter for SupabaseAdapter {
    async fn test_connection(&self, cfg: &ConnectConfig) -> Result<(u64, String), AdapterError> {
        check(cfg)?;
        PostgresAdapter
            .test_connection(cfg)
            .await
            .map_err(|error| hinted(cfg, error.to_string()))
    }

    async fn connect(&self, cfg: &ConnectConfig) -> Result<Box<dyn Session>, AdapterError> {
        check(cfg)?;
        let inner = PostgresAdapter
            .connect(cfg)
            .await
            .map_err(|error| hinted(cfg, error.to_string()))?;
        probe(inner.as_ref())
            .await
            .map_err(|message| hinted(cfg, message))?;
        Ok(Box::new(SupabaseSession::new(inner)))
    }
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

    use db_core::{Adapter, ConnectConfig, DatabaseDialect, SslMode};
    use serde_json::json;

    use super::{probe, SupabaseAdapter};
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
}
