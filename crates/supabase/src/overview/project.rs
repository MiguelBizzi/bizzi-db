use super::shape::Shape;
use super::sql::{epoch, when};

/// `pg_stat_activity` hides the kind of other roles' connections from a role without
/// `pg_read_all_stats`, whose count would be too low.
pub(super) fn sql(shape: &Shape) -> String {
    let started = epoch("pg_postmaster_start_time()");
    let reset = epoch("stats_reset");
    let migration = if shape.has("supabase_migrations", "schema_migrations", &["version"]) {
        let named = shape.has("supabase_migrations", "schema_migrations", &["name"]);
        let name = when(named, "name");
        format!(
            "(SELECT json_build_object('kind', 'migration', 'name', version,
               'details', json_build_object('title', {name}))
             FROM supabase_migrations.schema_migrations ORDER BY version DESC LIMIT 1)"
        )
    } else {
        "NULL".into()
    };
    format!(
        "\
SELECT json_build_object(
  'metrics', json_build_array(
    json_build_object('key', 'databaseBytes', 'value', pg_database_size(current_database())),
    json_build_object('key', 'connections', 'value',
      (SELECT count(*) FILTER (WHERE backend_type = 'client backend') FROM pg_stat_activity
       HAVING pg_has_role('pg_read_all_stats', 'USAGE'))),
    json_build_object('key', 'maxConnections', 'value',
      current_setting('max_connections')::int),
    json_build_object('key', 'blocksHit', 'value', blks_hit),
    json_build_object('key', 'blocksRead', 'value', blks_read),
    json_build_object('key', 'statsResetAt', 'value', {reset}),
    json_build_object('key', 'startedAt', 'value', {started})
  ),
  'items', (
    SELECT json_agg(item) FROM (
      SELECT json_build_object('kind', 'server', 'name', current_setting('server_version'),
        'details', json_build_object()) AS item
      UNION ALL
      SELECT {migration}::json
    ) items WHERE item IS NOT NULL
  )
)::text AS json
FROM pg_stat_database
WHERE datname = current_database()"
    )
}

#[cfg(test)]
mod tests {
    use super::sql;
    use crate::overview::shape::Shape;
    use crate::overview::testing::{after, after_as, items, metric, names, seed_shape};

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn the_project_describes_its_server() {
        let data = after("SELECT 1", &sql(&seed_shape().await)).await;
        assert!(metric(&data, "databaseBytes") > 1_000_000);
        assert!(metric(&data, "connections") >= 1);
        assert_eq!(metric(&data, "maxConnections"), 100);
        assert!(metric(&data, "blocksHit") > 0 && metric(&data, "blocksRead") >= 0);
        assert!(metric(&data, "startedAt") > 1_700_000_000);
        assert!(names(&data, "server")[0].starts_with("17."));
        let latest = &items(&data, "migration")[0];
        assert_eq!(latest["name"], "20260102090000");
        assert_eq!(latest["details"]["title"], "create_todos");
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn a_role_that_cannot_see_other_connections_gets_no_count() {
        let sql = sql(&Shape::default());
        let data = after_as("supabase_admin", "SET LOCAL ROLE limited", &sql).await;
        let connections = &data["metrics"][1];
        assert_eq!(connections["key"], "connections");
        assert!(connections["value"].is_null());
        assert_eq!(metric(&data, "maxConnections"), 100);
        assert!(names(&data, "migration").is_empty());
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn a_project_without_migrations_shows_none() {
        let data = after(
            "DELETE FROM supabase_migrations.schema_migrations",
            &sql(&seed_shape().await),
        )
        .await;
        assert!(names(&data, "migration").is_empty());
        assert_eq!(names(&data, "server").len(), 1);
    }
}
