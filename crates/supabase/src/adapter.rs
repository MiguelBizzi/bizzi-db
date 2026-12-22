use async_trait::async_trait;
use db_core::{Adapter, AdapterError, ConnectConfig, Session};
use db_postgres::PostgresAdapter;

use crate::session::SupabaseSession;

pub struct SupabaseAdapter;

#[async_trait]
impl Adapter for SupabaseAdapter {
    async fn test_connection(&self, cfg: &ConnectConfig) -> Result<(u64, String), AdapterError> {
        PostgresAdapter.test_connection(cfg).await
    }

    async fn connect(&self, cfg: &ConnectConfig) -> Result<Box<dyn Session>, AdapterError> {
        let inner = PostgresAdapter.connect(cfg).await?;
        Ok(Box::new(SupabaseSession::new(inner)))
    }
}
