//! Runs a section's statement against the local seed.

use db_core::{Adapter, ConnectConfig, DatabaseDialect, SslMode};
use serde_json::Value;

use super::shape::{Shape, SHAPE_SQL};
use crate::SupabaseAdapter;

/// The rows `sql` reads after `setup`, which is rolled back.
pub(super) async fn after(setup: &str, sql: &str) -> Value {
    after_as("postgres", setup, sql).await
}

/// Like `after`, signed in as `user`, whose password is the seed's `postgres`.
pub(super) async fn after_as(user: &str, setup: &str, sql: &str) -> Value {
    let var = |name: &str, default: &str| {
        std::env::var(format!("TEST_SUPABASE_{name}")).unwrap_or_else(|_| default.into())
    };
    let session = SupabaseAdapter
        .connect(&ConnectConfig {
            dialect: DatabaseDialect::Supabase,
            host: var("HOST", "127.0.0.1"),
            port: var("PORT", "5434").parse().expect("TEST_SUPABASE_PORT"),
            database: var("DB", "postgres"),
            user: if user == "postgres" {
                var("USER", user)
            } else {
                var("ADMIN_USER", user)
            },
            password: var("PASSWORD", "postgres"),
            ssl_mode: SslMode::Disabled,
            pool_size: 1,
            params: Default::default(),
        })
        .await
        .expect("connect to the Supabase seed");
    let script = format!("BEGIN; {setup}; {sql}; ROLLBACK;");
    let results = session.execute(&script, None).await.expect("execute");
    if let Some(error) = results.iter().find_map(|result| result.error.as_ref()) {
        panic!("{error}");
    }
    let cell = results
        .iter()
        .find_map(|result| result.rows.as_ref()?.first()?.get("json")?.as_str())
        .expect("a json row");
    serde_json::from_str(cell).expect("json")
}

pub(super) fn metric(data: &Value, key: &str) -> i64 {
    data["metrics"]
        .as_array()
        .expect("metrics")
        .iter()
        .find(|metric| metric["key"] == key)
        .and_then(|metric| metric["value"].as_i64())
        .unwrap_or_else(|| panic!("no metric {key} in {data}"))
}

/// What `postgres` can use of the seed.
pub(super) async fn seed_shape() -> Shape {
    serde_json::from_value(after("SELECT 1", SHAPE_SQL).await).expect("a shape")
}

/// What `user` can use after `setup`.
pub(super) async fn shape_after(user: &str, setup: &str) -> Shape {
    serde_json::from_value(after_as(user, setup, SHAPE_SQL).await).expect("a shape")
}

/// The name of each item of `kind`, in order.
pub(super) fn names(data: &Value, kind: &str) -> Vec<String> {
    items(data, kind)
        .iter()
        .map(|item| item["name"].as_str().expect("name").to_string())
        .collect()
}

pub(super) fn items<'a>(data: &'a Value, kind: &str) -> Vec<&'a Value> {
    data["items"]
        .as_array()
        .expect("items")
        .iter()
        .filter(|item| item["kind"] == kind)
        .collect()
}
