/// `schema` on an available one is the only schema its control file accepts.
pub(super) const SQL: &str = "\
WITH installed AS (
  SELECT e.extname, e.extversion, n.nspname, a.default_version, a.comment
  FROM pg_extension e
  JOIN pg_namespace n ON n.oid = e.extnamespace
  LEFT JOIN pg_available_extensions a ON a.name = e.extname
), available AS (
  SELECT a.name, a.default_version, a.comment, v.schema
  FROM pg_available_extensions a
  LEFT JOIN pg_available_extension_versions v ON v.name = a.name AND v.version = a.default_version
  WHERE a.installed_version IS NULL
)
SELECT json_build_object(
  'metrics', json_build_array(
    json_build_object('key', 'installed', 'value', (SELECT count(*) FROM installed)),
    json_build_object('key', 'available', 'value', (SELECT count(*) FROM available))),
  'items', COALESCE((SELECT json_agg(item ORDER BY part, schema, name) FROM (
    SELECT json_build_object(
      'kind', 'extension', 'schema', nspname, 'name', extname,
      'details', json_build_object('version', extversion, 'comment', comment,
        'newVersion', NULLIF(default_version, extversion))
    ) AS item, 1 AS part, nspname AS schema, extname AS name FROM installed
    UNION ALL
    SELECT json_build_object(
      'kind', 'availableExtension', 'schema', schema, 'name', name,
      'details', json_build_object('version', default_version, 'comment', comment)
    ), 2, NULL, name FROM available
  ) items), '[]')
)::text AS json";

#[cfg(test)]
mod tests {
    use super::SQL;
    use crate::overview::testing::{after, items, metric, names};

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn installed_and_available_extensions_are_apart() {
        let data = after("CREATE EXTENSION ltree SCHEMA extensions", SQL).await;
        assert_eq!(names(&data, "extension"), ["ltree", "plpgsql"]);
        assert_eq!(metric(&data, "installed"), 2);
        let ltree = items(&data, "extension")[0];
        assert_eq!(ltree["schema"], "extensions");
        assert_eq!(
            ltree["details"]["comment"],
            "data type for hierarchical tree-like structures"
        );
        assert!(ltree["details"]["newVersion"].is_null());
        let available = names(&data, "availableExtension");
        assert_eq!(metric(&data, "available"), available.len() as i64);
        assert!(!available.contains(&"ltree".to_string()));
        let hstore = items(&data, "availableExtension")
            .into_iter()
            .find(|item| item["name"] == "hstore")
            .expect("hstore");
        assert!(hstore["schema"].is_null());
        assert!(
            hstore["details"]["version"].is_string() && hstore["details"]["comment"].is_string()
        );
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn an_extension_with_a_newer_version_says_so() {
        let data = after("CREATE EXTENSION hstore VERSION '1.4'", SQL).await;
        let hstore = items(&data, "extension")
            .into_iter()
            .find(|item| item["name"] == "hstore")
            .unwrap();
        assert_eq!(hstore["details"]["version"], "1.4");
        assert_eq!(hstore["details"]["newVersion"], "1.8");
    }
}
